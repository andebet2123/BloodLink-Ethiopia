import { BadRequestException, Body, Controller, Get, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { gregorianToEthiopian } from '../core/localization.mjs';
import { DatabaseService } from '../infrastructure/database.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';

@Controller()
export class FacilitiesDrivesController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
  ) {}

  @Get('facilities')
  async listFacilities(@Req() req: Request) {
    await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      `SELECT id, code, name, name_am AS "nameAm", facility_type AS "facilityType",
              area_type AS "areaType", region, city, address, contact_phone AS "contactPhone", is_active AS "isActive"
       FROM facilities WHERE deleted_at IS NULL ORDER BY name ASC`,
    );
    return { facilities: res.rows };
  }

  @Post('facilities')
  async createFacility(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requireAnyRole(actor, ['ADMIN']);
    const code = String(body.code || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    if (!code || !name) throw new BadRequestException('Facility code and name are required.');
    const fType = body.facilityType === 'BLOOD_BANK' ? 'BLOOD_BANK' : 'HOSPITAL';
    const areaType = body.areaType === 'RURAL' ? 'RURAL' : 'URBAN';
    const lat = Number(body.lat ?? 9.0108);
    const lon = Number(body.lon ?? 38.7525);

    const res = await this.db.query(
      `INSERT INTO facilities (code, name, name_am, facility_type, area_type, region, city, address, contact_phone, location)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ST_SetSRID(ST_MakePoint($10, $11), 4326)::geography)
       RETURNING id, code, name, name_am AS "nameAm", facility_type AS "facilityType",
                 area_type AS "areaType", region, city, address, contact_phone AS "contactPhone", is_active AS "isActive"`,
      [
        code,
        name,
        String(body.nameAm || name),
        fType,
        areaType,
        String(body.region || 'Addis Ababa'),
        String(body.city || 'Addis Ababa'),
        String(body.address || 'Ethiopia'),
        String(body.contactPhone || '+251115513140'),
        lon,
        lat,
      ],
    );
    await this.auth.logAudit(actor, 'FACILITY_CREATED', 'facilities', res.rows[0].id, { code });
    return { facility: res.rows[0] };
  }

  @Get('drives')
  async listDrives(@Req() req: Request) {
    await this.auth.authenticateRequest(req);
    const res = await this.db.query(
      `SELECT d.id, d.facility_id AS "facilityId", d.title, d.title_am AS "titleAm", d.venue,
              d.area_type AS "areaType", d.starts_at AS "startsAt", d.ends_at AS "endsAt",
              d.capacity, d.booked_count AS "bookedCount", d.status,
              (SELECT COUNT(*)::int FROM volunteer_registrations v WHERE v.drive_id = d.id AND v.status <> 'CANCELLED') AS "volunteersRegistered"
       FROM mobile_drives d ORDER BY d.starts_at ASC`,
    );
    return {
      drives: res.rows.map((d) => ({ ...d, startsAtEthiopian: gregorianToEthiopian(d.startsAt) })),
    };
  }

  @Post('drives')
  async createDrive(@Req() req: Request, @Body() body: Record<string, any>) {
    const actor = await this.auth.authenticateRequest(req);
    this.auth.requirePerm(actor, 'drives:write');
    const title = String(body.title || '').trim();
    const venue = String(body.venue || '').trim();
    if (!title || !venue) throw new BadRequestException('Drive title and venue are required.');
    const startsAt = body.startsAt || new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
    const endsAt = body.endsAt || new Date(new Date(startsAt).getTime() + 6 * 3600 * 1000).toISOString();
    const areaType = body.areaType === 'RURAL' ? 'RURAL' : 'URBAN';
    const capacity = Math.max(1, Number(body.capacity || 100));
    let facilityId = body.facilityId || actor.facilityId;
    if (!facilityId) {
      const f = await this.db.query("SELECT id FROM facilities WHERE facility_type = 'BLOOD_BANK' LIMIT 1");
      facilityId = f.rows[0]?.id;
    }
    const res = await this.db.query(
      `INSERT INTO mobile_drives (facility_id, title, title_am, venue, area_type, location, starts_at, ends_at, capacity, status, created_by)
       VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6, $7), 4326)::geography, $8, $9, $10, 'PLANNED', $11)
       RETURNING id, facility_id AS "facilityId", title, title_am AS "titleAm", venue, area_type AS "areaType",
                 starts_at AS "startsAt", ends_at AS "endsAt", capacity, booked_count AS "bookedCount", status`,
      [
        facilityId,
        title,
        String(body.titleAm || title),
        venue,
        areaType,
        Number(body.lon ?? 38.7525),
        Number(body.lat ?? 9.0108),
        startsAt,
        endsAt,
        capacity,
        actor.id,
      ],
    );
    await this.auth.logAudit(actor, 'DRIVE_CREATED', 'mobile_drives', res.rows[0].id, { title });
    return { drive: { ...res.rows[0], startsAtEthiopian: gregorianToEthiopian(res.rows[0].startsAt) } };
  }
}
