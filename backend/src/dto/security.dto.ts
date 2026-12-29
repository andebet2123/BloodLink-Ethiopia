import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const BLOOD_TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+', 'UNKNOWN'] as const;

export class RequestOtpDto {
  @IsString()
  @MaxLength(20)
  phone!: string;

  @IsOptional()
  @IsIn(['LOGIN', 'REGISTER', 'STEP_UP'])
  purpose?: string;

  @IsOptional()
  @IsIn(['am', 'en'])
  locale?: string;
}

export class VerifyRegisterOtpDto {
  @IsString()
  @MaxLength(20)
  phone!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(6)
  otp!: string;
}

export class GoogleAuthDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  role?: string;

  @IsOptional()
  @IsIn(['am', 'en', 'om', 'ti'])
  preferredLocale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  mfaCode?: string;
}

export class LinkGoogleDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;
}

export class VerifyOtpDto {
  @IsString()
  @MaxLength(20)
  phone!: string;

  @IsString()
  @MinLength(4)
  @MaxLength(10)
  otp!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceId?: string;
}

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName!: string;

  @IsEmail()
  @MaxLength(200)
  email!: string;

  @IsString()
  @MaxLength(20)
  phone!: string;

  @IsString()
  @MinLength(20)
  @MaxLength(256)
  phoneVerificationToken!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  role?: string;

  @IsOptional()
  @IsIn(['am', 'en', 'om', 'ti'])
  preferredLocale?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  dateOfBirth?: string;

  @IsOptional()
  @IsIn(['M', 'F'])
  sex?: string;

  @IsOptional()
  @IsNumber()
  @Min(20)
  @Max(300)
  weightKg?: number;

  @IsOptional()
  @IsIn(BLOOD_TYPES as unknown as string[])
  selfReportedBloodType?: string;

  @IsOptional()
  @IsIn(['URBAN', 'RURAL'])
  homeAreaType?: string;
}

export class LoginDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  identifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  deviceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  mfaCode?: string;
}

export class VerifyMfaDto {
  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code!: string;
}

export class DisableMfaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(20)
  code!: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  refreshToken?: string;
}

export class RefreshDto {
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  refreshToken?: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(200)
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(10)
  @MaxLength(256)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword!: string;
}

export class UpdateAlertStatusDto {
  @IsIn(['PENDING', 'CONFIRMED', 'RESOLVED'])
  status!: string;
}

export class UpdateUserRoleDto {
  @IsString()
  @MaxLength(40)
  role!: string;
}

export class UpdateUserStatusDto {
  @IsBoolean()
  isActive!: boolean;
}

export class ContactMessageDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name!: string;

  @IsEmail()
  @MaxLength(200)
  email!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(200)
  subject!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(4000)
  message!: string;
}

export class InitiatePaymentDto {
  @IsNumber()
  @IsPositive()
  @Max(1000000)
  amountEtb!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  provider?: string;

  @IsOptional()
  @IsIn(['CAMPAIGN_SUPPORT', 'OPERATIONAL_SERVICE', 'EQUIPMENT_SPONSORSHIP'])
  purpose?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  idempotencyKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  facilityId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
