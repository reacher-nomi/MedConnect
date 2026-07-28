/**
 * Auth API calls + DTO → domain mapping.
 * The only module allowed to talk to apiClient for auth concerns.
 */
import { apiClient, ensureCsrfCookie } from '../../lib/apiClient';
import type { LoginResponse, UserDto, UserInfoResponse } from '../../types/dto';
import type { LoginCredentials, RegisterData, User } from '../../types/auth';

/** DTO → domain. Keeps snake_case confined to the network boundary. */
export function toUser(dto: UserDto): User {
  return {
    id: String(dto.id),
    email: dto.email,
    username: dto.username,
    firstName: dto.first_name,
    lastName: dto.last_name,
    role: dto.role,
    // Deprecated alias. 31 components still read `userType`; keeping both
    // lets us migrate them gradually instead of in one risky sweep.
    userType: dto.role,
  };
}

/**
 * Who am I? The server is the source of truth for identity.
 * Replaces reading a User object out of localStorage, which the user could edit.
 */
export async function fetchSession(): Promise<User> {
  const res = await apiClient<UserInfoResponse>('/user/');
  return toUser(res.user);
}

export async function login(credentials: LoginCredentials): Promise<User> {
  await ensureCsrfCookie();

  const res = await apiClient<LoginResponse>('/login/', {
    method: 'POST',
    body: {
      username_or_email: credentials.email,
      password: credentials.password,
      // Server-verified. A wrong choice returns 403 with the real role.
      expected_role: credentials.expectedRole ?? '',
    },
  });

  const user = toUser(res.user);

  if (res.user.patient_profile) {
    const p = res.user.patient_profile;
    user.patientProfile = {
      dateOfBirth: p.date_of_birth,
      gender: p.gender,
      conditions: p.cancer_type ? [p.cancer_type] : [],
      medications: [],
      allergies: p.allergies ? [p.allergies] : [],
    };
  }

  if (res.user.researcher_profile?.title) {
    const r = res.user.researcher_profile;
    user.researcherProfile = {
      title: r.title ?? '',
      institution: r.institution ?? '',
      specialization: r.specialization ?? '',
      licenseNumber: r.license_number,
    };
  }

  return user;
}

export async function register(data: RegisterData): Promise<void> {
  if (data.password !== data.confirmPassword) {
    throw new Error('Passwords do not match');
  }
  if (data.password.length < 8) {
    throw new Error('Password must be at least 8 characters');
  }

  await ensureCsrfCookie();

  const common = {
    email: data.email,
    password: data.password,
    first_name: data.firstName,
    last_name: data.lastName,
    // NOTE: `username` is deliberately NOT sent. It used to be generated in the
    // browser as `${emailPrefix}${Date.now()}`, which is why the database is
    // full of names like `testnomi1774782829724`. Uniqueness is the database's
    // job — the backend should derive the username (and must, for this to work).
  };

  const endpoint =
    data.userType === 'patient' ? '/register/patient/' : '/register/researcher/';

  const body =
    data.userType === 'patient'
      ? {
          ...common,
          date_of_birth: data.dateOfBirth,
          gender: data.gender,
          cancer_type: data.cancerType,
          phone_number: data.phone,
        }
      : {
          ...common,
          title: data.title,
          institution: data.company,
          specialization: data.specialization,
          phone_number: data.phone,
        };

  await apiClient(endpoint, { method: 'POST', body });
}

/** Actually ends the server session. The old logout() only cleared localStorage. */
export async function logout(): Promise<void> {
  await apiClient('/logout/', { method: 'POST' });
}
