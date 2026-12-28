import { NextRequest, NextResponse } from "next/server";
import { verifySelfOnboardingInviteToken } from "@/lib/auth";
import { createEmployeeWithOnboarding } from "@/lib/employee-creation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const token = (searchParams.get("invite") || "").trim();
  if (!token) {
    return NextResponse.json({ valid: false, error: "Invite token is missing." }, { status: 400 });
  }
  const verified = await verifySelfOnboardingInviteToken(token);
  if (!verified) {
    return NextResponse.json({ valid: false, error: "Invite link is invalid or expired." }, { status: 401 });
  }
  return NextResponse.json({
    valid: true,
    issuedByName: verified.issuedByName || "HR Team",
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = String(body.inviteToken || "").trim();
    if (!token) {
      return NextResponse.json(
        { error: "Onboarding invite token is required. Please use the link shared by HR." },
        { status: 401 }
      );
    }

    const invite = await verifySelfOnboardingInviteToken(token);
    if (!invite) {
      return NextResponse.json(
        { error: "This onboarding invite link has expired or is invalid. Ask HR for a fresh link." },
        { status: 401 }
      );
    }

    const cleanMonthly = Number(body.monthlySalary ?? body.monthlyGross);
    if (!Number.isFinite(cleanMonthly) || cleanMonthly <= 0) {
      return NextResponse.json(
        { error: "Please enter a valid Monthly Salary (₹)." },
        { status: 400 }
      );
    }

    const cleanAadhaar = String(body.aadhaarNumber || "").replace(/\s+/g, "").trim();
    if (cleanAadhaar.length !== 12) {
      return NextResponse.json(
        { error: "Please enter your complete 12-digit Aadhaar Card number." },
        { status: 400 }
      );
    }

    const cleanPersonalEmail = String(body.personalEmail || "").trim().toLowerCase();

    const response = await createEmployeeWithOnboarding(
      {
        ...body,
        personalEmail: cleanPersonalEmail,
        monthlySalary: cleanMonthly,
        annualCTC: Math.round(cleanMonthly * 12),
        workEmail: cleanPersonalEmail,
        loginEmail: cleanPersonalEmail,
        role: "employee",
        sendVerification: true,
      },
      {
        name: `${body.name || "Employee"} (Self-Onboarding)`,
        userId: invite.issuedBy || "HR-INVITE",
        role: "employee",
        auditAction: "Self-Onboarded via Shareable Link",
      },
      req,
      {
        forceEmployeeRole: true,
        forceVerification: true,
        skipBiometric: true,
      }
    );

    const status = response.status;
    const data = await response.json();
    if (status >= 400) {
      return NextResponse.json(data, { status });
    }

    return NextResponse.json({
      success: true,
      employeeId: data.employee?.employeeId,
      name: data.employee?.name,
      email: data.employee?.personalEmail || data.employee?.workEmail,
      monthlyGross: data.employee?.salary?.monthlyGross,
      annualCtc: data.employee?.salary?.annualCtc,
      emailSent: data.emailSent,
      emailError: data.emailError,
      generatedLettersCount: data.generatedLettersCount,
    });
  } catch (error: any) {
    console.error("[Self-Onboarding Submit Error]", error);
    return NextResponse.json(
      { error: error?.message || "Failed to complete self-onboarding submission." },
      { status: 500 }
    );
  }
}
