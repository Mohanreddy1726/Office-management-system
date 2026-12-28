import { NextRequest, NextResponse } from "next/server";
import { resolveRequestActor, signSelfOnboardingInviteToken } from "@/lib/auth";
import { getAppUrl } from "@/lib/email";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor || (actor.role !== "super_admin" && actor.role !== "hr_admin")) {
      return NextResponse.json({ error: "Forbidden. Super Admin or HR Admin required." }, { status: 403 });
    }

    const token = await signSelfOnboardingInviteToken(
      {
        issuedBy: actor.userId,
        issuedByName: actor.name || "HR Admin",
      },
      "30d"
    );

    const origin = getAppUrl(req);
    const shareUrl = `${origin}/self-onboarding?invite=${encodeURIComponent(token)}`;

    return NextResponse.json({
      success: true,
      token,
      shareUrl,
      expiresInDays: 30,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Failed to generate invite link." }, { status: 500 });
  }
}
