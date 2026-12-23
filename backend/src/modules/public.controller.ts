import { BadRequestException, Body, Controller, Get, Inject, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { BLOOD_TYPES } from '../core/compatibility.mjs';
import { gregorianToEthiopian } from '../core/localization.mjs';
import { DatabaseService } from '../infrastructure/database.service.js';
import { RedisService } from '../infrastructure/redis.service.js';
import { AuthGuardService } from '../infrastructure/auth-guard.service.js';
import { ContactMessageDto } from '../dto/security.dto.js';

const DEFAULT_PUBLIC_SETTINGS = {
  organizationName: 'BloodLink Ethiopia',
  organizationNameAm: 'ብለድሊንክ ኢትዮጵያ',
  contactEmail: 'info@bloodlink.et',
  contactPhone: '+251115513140',
  emergencyHotline: '907',
  address: 'Churchill Ave, Addis Ababa, Ethiopia',
  addressAm: 'ቸርችል ጎዳና፣ አዲስ አበባ፣ ኢትዮጵያ',
  supportHours: '24/7 Emergency Blood Coordination',
  socialLinks: {},
};

@Controller()
export class PublicController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuthGuardService) private readonly auth: AuthGuardService,
  ) {}

  private async loadPublicSettings() {
    const res = await this.db.query(
      "SELECT setting_key, value_json FROM system_settings WHERE is_public = TRUE",
    );
    const merged: Record<string, unknown> = { ...DEFAULT_PUBLIC_SETTINGS };
    for (const row of res.rows) {
      merged[row.setting_key] = row.value_json;
    }
    return merged;
  }

  @Get('public/settings')
  async getSettings() {
    return this.loadPublicSettings();
  }

  @Get('public/facilities')
  async getFacilities() {
    const res = await this.db.query(
      `SELECT id, code, name, name_am AS "nameAm", facility_type AS "facilityType",
              area_type AS "areaType", region, city, address, contact_phone AS "contactPhone", is_active AS "isActive"
       FROM facilities
       WHERE deleted_at IS NULL AND is_active = TRUE
       ORDER BY name ASC`,
    );
    return { facilities: res.rows };
  }

  @Get('public/campaigns')
  async getCampaigns() {
    const res = await this.db.query(
      `SELECT d.id, d.facility_id AS "facilityId", d.title, d.title_am AS "titleAm", d.venue,
              d.area_type AS "areaType", d.starts_at AS "startsAt", d.ends_at AS "endsAt",
              d.capacity, d.booked_count AS "bookedCount", d.status,
              (SELECT COUNT(*)::int FROM volunteer_registrations v WHERE v.drive_id = d.id AND v.status <> 'CANCELLED') AS "volunteersRegistered"
       FROM mobile_drives d
       ORDER BY d.starts_at ASC`,
    );
    return {
      campaigns: res.rows.map((d) => ({
        ...d,
        startsAtEthiopian: gregorianToEthiopian(d.startsAt),
      })),
    };
  }

  @Get('public/compatibility')
  async getCompatibility() {
    const res = await this.db.query(
      `SELECT recipient_blood_type, donor_blood_type, component_type
       FROM blood_compatibility
       WHERE is_compatible = TRUE
       ORDER BY recipient_blood_type, component_type, priority_rank`,
    );
    const matrix = BLOOD_TYPES.map((rt) => ({
      recipientBloodType: rt,
      rbcDonors: res.rows
        .filter((r) => r.recipient_blood_type === rt && r.component_type === 'RBC')
        .map((r) => r.donor_blood_type),
      plasmaDonors: res.rows
        .filter((r) => r.recipient_blood_type === rt && r.component_type === 'PLASMA')
        .map((r) => r.donor_blood_type),
    }));
    return { matrix };
  }

  @Get('public/overview')
  async getOverview() {
    const [statsRes, stockRes, campaignsRes, facilitiesRes, settings] = await Promise.all([
      this.db.query(
        `SELECT
           (SELECT COUNT(*)::int FROM facilities WHERE deleted_at IS NULL AND is_active = TRUE) AS "facilitiesCount",
           (SELECT COUNT(*)::int FROM mobile_drives WHERE status IN ('PLANNED', 'ACTIVE')) AS "activeCampaignsCount",
           (SELECT COUNT(*)::int FROM blood_units WHERE status = 'AVAILABLE' AND tti_overall_status = 'NEGATIVE' AND expires_at > NOW()) AS "availableUnitsCount",
           (SELECT COUNT(*)::int FROM donor_profiles WHERE blood_type_verified = TRUE AND anonymised_at IS NULL) AS "verifiedDonorsCount",
           (SELECT COUNT(*)::int FROM blood_requests WHERE status NOT IN ('FULFILLED', 'CANCELLED')) AS "openRequestsCount",
           (SELECT COALESCE(SUM(total_verified_donations), 0)::int FROM donor_profiles) AS "totalVerifiedDonations"`,
      ),
      this.db.query(
        `SELECT blood_type, COUNT(*)::int AS cnt
         FROM blood_units
         WHERE status = 'AVAILABLE' AND tti_overall_status = 'NEGATIVE' AND expires_at > NOW()
         GROUP BY blood_type`,
      ),
      this.getCampaigns(),
      this.getFacilities(),
      this.loadPublicSettings(),
    ]);
    const stockByType: Record<string, number> = Object.fromEntries(BLOOD_TYPES.map((bt) => [bt, 0]));
    for (const row of stockRes.rows) {
      stockByType[row.blood_type] = Number(row.cnt);
    }
    return {
      stats: statsRes.rows[0],
      stockByType,
      settings,
      campaigns: campaignsRes.campaigns,
      facilities: facilitiesRes.facilities,
    };
  }

  @Post('contact')
  async submitContact(@Req() req: Request, @Body() body: ContactMessageDto) {
    const check = await this.redis.checkRateLimit('public-contact', req.ip || 'local', 10, 60_000);
    if (!check.allowed) {
      throw new BadRequestException(`Too many requests. Retry in ${check.retryAfterSeconds}s`);
    }
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();
    if (name.length < 2) throw new BadRequestException('Name must be at least 2 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Valid email address is required.');
    if (subject.length < 3) throw new BadRequestException('Subject must be at least 3 characters.');
    if (message.length < 10) throw new BadRequestException('Message must be at least 10 characters.');

    return this.db.withTransaction(async (client) => {
      const ins = await client.query(
        `INSERT INTO contact_messages (name, email, subject, message, status)
         VALUES ($1, $2, $3, $4, 'OPEN')
         RETURNING id, created_at AS "createdAt"`,
        [name, email, subject, message],
      );
      for (const role of ['ADMIN', 'SUPER_ADMIN']) {
        await this.auth.emitNotification(
          {
            recipientRole: role,
            kind: 'CONTACT_MESSAGE',
            title: 'New Contact Inquiry',
            titleAm: 'አዲስ የአግኙን መልእክት',
            body: `Subject: ${subject}`,
            bodyAm: `ርዕስ፡ ${subject}`,
          },
          client,
        );
      }
      return { submitted: true, id: ins.rows[0].id, createdAt: ins.rows[0].createdAt };
    });
  }
}
