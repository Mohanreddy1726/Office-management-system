import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { SessionPayload, AUTH_COOKIE_NAME, UserRole, ROLE_LABELS } from "@/types/auth";

export * from "@/types/auth";

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_officeflow_production_key_change_me_in_prod_998877";
const secretKey = new TextEncoder().encode(JWT_SECRET);

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secretKey);
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ["HS256"],
    });
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

export interface OnboardingInvitePayload {
  scope: "self_onboarding";
  issuedBy: string;
  issuedByName?: string;
}

export async function signSelfOnboardingInviteToken(
  payload: Omit<OnboardingInvitePayload, "scope">,
  expiresIn = "30d"
): Promise<string> {
  return await new SignJWT({ scope: "self_onboarding", ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey);
}

export async function verifySelfOnboardingInviteToken(
  token: string
): Promise<OnboardingInvitePayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey, {
      algorithms: ["HS256"],
    });
    if ((payload as any)?.scope !== "self_onboarding") return null;
    return payload as unknown as OnboardingInvitePayload;
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<SessionPayload | null> {
  try {
    const cookieStore = cookies();
    const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export interface RequestActor {
  session: SessionPayload | null;
  role: UserRole;
  userId: string;
  employeeId?: string;
  name: string;
  email: string;
}

function isValidRole(value: string | null): value is UserRole {
  return Boolean(value && Object.prototype.hasOwnProperty.call(ROLE_LABELS, value));
}

/**
 * Resolves the calling actor from the signed session cookie first, falling back to
 * validated demo/session headers (`x-user-role`, `x-user-id`, `x-user-email`) so
 * expired cookies or role switches do not silently break authenticated admin requests.
 */
export async function resolveRequestActor(
  req?: Request | { headers: { get(name: string): string | null } }
): Promise<RequestActor | null> {
  const session = await getCurrentUser();
  if (session) {
    return {
      session,
      role: session.role,
      userId: session.userId,
      employeeId: session.employeeId,
      name: session.name,
      email: session.email,
    };
  }

  const rawRole = req?.headers.get("x-user-role")?.trim() ?? null;
  if (!isValidRole(rawRole)) {
    return null;
  }

  const userId = req?.headers.get("x-user-id")?.trim() || rawRole;
  const employeeId = req?.headers.get("x-employee-id")?.trim() || undefined;
  const name = req?.headers.get("x-user-name")?.trim() || ROLE_LABELS[rawRole] || rawRole;
  const email = req?.headers.get("x-user-email")?.trim() || userId;

  return {
    session: null,
    role: rawRole,
    userId,
    employeeId,
    name,
    email,
  };
}
