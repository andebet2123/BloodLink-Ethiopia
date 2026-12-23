/**
 * BloodLink Ethiopia — Transactional PostgreSQL Repositories
 * Enforces ACID transactions, row-level locking (FOR UPDATE SKIP LOCKED for FEFO),
 * cross-organization facility isolation, and idempotent payment inserts.
 */

export async function runInTransaction(pool, workFn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await workFn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function reserveFefoUnitTx(client, { requestId, bloodType, componentType, actorUserId }) {
  // Lock earliest-expiring AVAILABLE + TTI-NEGATIVE unit atomically (prevents double-reservation races!)
  const pickRes = await client.query(
    `SELECT id, unit_code, blood_type, component_type, status, expires_at
     FROM blood_units
     WHERE blood_type = $1
       AND component_type = $2
       AND status = 'AVAILABLE'
       AND tti_overall_status = 'NEGATIVE'
       AND expires_at > NOW()
     ORDER BY expires_at ASC
     LIMIT 1
     FOR UPDATE SKIP LOCKED`,
    [bloodType, componentType],
  );
  if (pickRes.rowCount === 0) {
    return null;
  }
  const unit = pickRes.rows[0];
  await client.query(
    `UPDATE blood_units
     SET status = 'RESERVED', reserved_for_request_id = $1, version = version + 1
     WHERE id = $2`,
    [requestId, unit.id],
  );
  await client.query(
    `INSERT INTO unit_status_history (unit_id, from_status, to_status, actor_user_id, reason)
     VALUES ($1, 'AVAILABLE', 'RESERVED', $2, $3)`,
    [unit.id, actorUserId || null, `FEFO reserve for request ${requestId}`],
  );
  await client.query(
    `UPDATE blood_requests
     SET units_reserved = units_reserved + 1,
         status = CASE WHEN units_reserved + 1 + units_issued >= units_requested THEN 'PARTIALLY_FULFILLED' ELSE status END
     WHERE id = $1`,
    [requestId],
  );
  return unit;
}

export async function listRequestsByFacilityScope(client, { role, facilityId, requesterUserId }) {
  if (role === 'HOSPITAL_ADMIN' || role === 'HOSPITAL_STAFF') {
    const res = await client.query(
      `SELECT id, request_code, hospital_facility_id, urgency, blood_type, component_type,
              units_requested, units_reserved, units_issued, status, patient_ref_code, needed_by
       FROM blood_requests
       WHERE hospital_facility_id = $1
       ORDER BY needed_by ASC`,
      [facilityId],
    );
    return res.rows;
  }
  if (role === 'REQUESTER') {
    const res = await client.query(
      `SELECT id, request_code, hospital_facility_id, urgency, blood_type, component_type,
              units_requested, units_reserved, units_issued, status, patient_ref_code, needed_by
       FROM blood_requests
       WHERE created_by = $1
       ORDER BY created_at DESC`,
      [requesterUserId],
    );
    return res.rows;
  }
  const res = await client.query(
    `SELECT id, request_code, hospital_facility_id, urgency, blood_type, component_type,
            units_requested, units_reserved, units_issued, status, patient_ref_code, needed_by
     FROM blood_requests
     ORDER BY needed_by ASC`,
  );
  return res.rows;
}

export async function insertPaymentIdempotent(client, payment) {
  const res = await client.query(
    `INSERT INTO payments (
       tx_ref, idempotency_key, user_id, facility_id, provider, purpose,
       amount_etb, currency, status, gateway_reference, is_sandbox, description
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING *`,
    [
      payment.txRef,
      payment.idempotencyKey,
      payment.userId || null,
      payment.facilityId || null,
      payment.provider,
      payment.purpose,
      payment.amountEtb,
      payment.currency || 'ETB',
      payment.status || 'PENDING',
      payment.gatewayReference || null,
      Boolean(payment.isSandbox),
      payment.description || '',
    ],
  );
  if (res.rowCount > 0) {
    return { payment: res.rows[0], deduplicated: false };
  }
  const existing = await client.query('SELECT * FROM payments WHERE idempotency_key = $1', [payment.idempotencyKey]);
  return { payment: existing.rows[0], deduplicated: true };
}
