/**
 * Domain types for authentication — the shapes the app works with.
 *
 * Everything here is backed by a real backend field. The previous version
 * declared `privacySettings`, `verificationStatus`, `profileComplete`,
 * `publications` and `dataRetentionPeriod`; the API returns none of them, so
 * they were hardcoded at login and TypeScript reported the code as sound
 * because the lie was written into the type. If you want those features,
 * add the Django columns first, then the fields here.
 */

export type Role = 'patient' | 'researcher';

export interface User {
  id: string;
  username: string;
  email: string;
  firstName: string;
  lastName: string;

  /** Canonical field. Matches the `role` column on Profile. */
  role: Role;

  /**
   * @deprecated Alias for `role`. 31 call sites still read `userType`;
   * migrate them to `role` and then delete this.
   */
  userType: Role;

  patientProfile?: PatientProfile;
  researcherProfile?: ResearcherProfile;
}

export interface PatientProfile {
  dateOfBirth?: string;
  gender?: string;
  conditions: string[];
  medications: string[];
  allergies: string[];
  emergencyContact?: EmergencyContact;
}

export interface ResearcherProfile {
  title: string;
  institution: string;
  specialization: string;
  licenseNumber?: string;
}

export interface EmergencyContact {
  name: string;
  relationship: string;
  phone: string;
  email?: string;
}

export interface LoginCredentials {
  /** Accepts a username or an email — the backend tries both. */
  email: string;
  password: string;
  /**
   * Which portal the user chose. The server VERIFIES this against the account
   * and rejects a mismatch — it is a guard, not a hint. An earlier version
   * collected a role and ignored it, so picking "Researcher" and entering
   * patient credentials silently signed you in as a patient.
   */
  expectedRole?: Role;
}

export interface RegisterData {
  email: string;
  password: string;
  confirmPassword: string;
  firstName: string;
  lastName: string;
  userType: Role;
  phone: string;

  // Patient-specific
  dateOfBirth?: string;
  gender?: string;
  cancerType?: string;

  // Researcher-specific
  title?: string;
  company?: string;
  specialization?: string;
  licenseNumber?: string;
}
