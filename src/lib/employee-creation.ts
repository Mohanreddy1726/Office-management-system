import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { connectToDatabase } from "@/lib/db";
import { Employee } from "@/models/Employee";
import { User } from "@/models/User";
import { AuditLog } from "@/models/AuditLog";
import { BiometricMapping } from "@/models/Biometric";
import { reconcileEmployeePunches } from "@/lib/biometric-sync";
import { ensureOnboardingLettersForEmployee } from "@/lib/onboarding-letters";
import { generateNextGvkEmployeeId, getEmployeeWeekOffPolicy } from "@/lib/policies";
import { getMockStore } from "@/lib/mock-db";
import { sendVerificationEmail, getAppUrl } from "@/lib/email";

export interface CreateEmployeeActor {
  name: string;
  userId: string;
  role: string;
  auditAction?: string;
}

/**
 * Shared server-side employee onboarding workflow used by both HR Add Employee
 * (`POST /api/employees`) and the Shareable Self-Onboarding portal (`POST /api/onboarding/self`).
 * Computes `annualCtc = monthlyGross * 12` when monthly salary is entered, reuses
 * personal email for work/login, assigns `GVKEMPYYYYDDMM0001` sequential IDs,
 * generates onboarding letters, and dispatches the verification link.
 */
export async function createEmployeeWithOnboarding(
  body: any,
  actor: CreateEmployeeActor,
  req: Request,
  options?: { forceEmployeeRole?: boolean; forceVerification?: boolean; skipBiometric?: boolean }
) {
  if (!body.name || !body.designation || !body.phone) {
    return NextResponse.json(
      { error: "Name, designation, and phone number are required." },
      { status: 400 }
    );
  }

  const cleanAadhaar = String(body.aadhaarNumber || "").replace(/\s+/g, "").trim();
  if (cleanAadhaar && !/^\d{12}$/.test(cleanAadhaar)) {
    return NextResponse.json(
      { error: "Aadhaar Card number must be exactly 12 digits." },
      { status: 400 }
    );
  }

  const rawMonthly = Number(body.monthlySalary ?? body.monthlyGross);
  const rawAnnual = Number(body.annualCTC ?? body.annualCtc);
  const monthlyGross =
    Number.isFinite(rawMonthly) && rawMonthly > 0
      ? Math.round(rawMonthly)
      : Number.isFinite(rawAnnual) && rawAnnual > 0
      ? Math.round(rawAnnual / 12)
      : 0;
  const annualCtc =
    Number.isFinite(rawMonthly) && rawMonthly > 0
      ? Math.round(monthlyGross * 12)
      : Number.isFinite(rawAnnual) && rawAnnual > 0
      ? Math.round(rawAnnual)
      : 0;

  const basic = monthlyGross;
  const hra = 0;
  const specialAllowance = 0;

  const personalEmail = String(body.personalEmail || "").toLowerCase().trim();
  const workEmail = (personalEmail || String(body.workEmail || body.email || "")).toLowerCase().trim();
  const primaryEmail = personalEmail || workEmail;

  if (!primaryEmail || !primaryEmail.includes("@")) {
    return NextResponse.json(
      { error: "A valid personal email address is required." },
      { status: 400 }
    );
  }

  const loginEmail = (personalEmail || String(body.loginEmail || workEmail)).toLowerCase().trim();
  const loginPassword =
    String(body.loginPassword || "").trim() || `GvkEmp@${Math.floor(1000 + Math.random() * 9000)}`;
  const userRole = options?.forceEmployeeRole ? "employee" : body.role || "employee";
  const shouldSendVerification = options?.forceVerification ? true : body.sendVerification !== false;

  const statusChoice =
    body.statusChoice ||
    body.initialStatus ||
    (body.status !== "Pending Verification" ? body.status : undefined) ||
    "Active";
  const isProbation = statusChoice === "Probation";
  const probationMonths = isProbation ? Number(body.probationMonths) || 3 : 0;
  const probationEndDate = isProbation
    ? new Date(Date.now() + probationMonths * 30 * 86400000).toISOString().slice(0, 10)
    : undefined;

  const conn = await connectToDatabase();
  if (conn) {
    const existingEmp = await Employee.findOne({
      $or: [
        { workEmail: primaryEmail },
        { personalEmail: primaryEmail },
        { email: primaryEmail },
        ...(workEmail ? [{ workEmail }, { email: workEmail }] : []),
        ...(personalEmail ? [{ personalEmail }, { email: personalEmail }] : []),
      ],
    });
    if (existingEmp) {
      return NextResponse.json(
        {
          error: `An employee with email ${primaryEmail} is already registered (${existingEmp.name} - ${existingEmp.employeeId}).`,
        },
        { status: 400 }
      );
    }

    if (cleanAadhaar) {
      const existingAadhaar = await Employee.findOne({ aadhaarNumber: cleanAadhaar });
      if (existingAadhaar) {
        return NextResponse.json(
          {
            error: `Employee with Aadhaar Number ${cleanAadhaar.slice(0, 4)}...${cleanAadhaar.slice(-4)} is already registered (${existingAadhaar.name}).`,
          },
          { status: 400 }
        );
      }
    }

    const existingIds = await Employee.find({ employeeId: /^GVKEMP/i }, "employeeId").lean();
    const nextId = generateNextGvkEmployeeId(existingIds.map((row) => row.employeeId));

    const emergencyStr =
      typeof body.emergencyContact === "string"
        ? body.emergencyContact.trim()
        : body.emergencyContact?.phone || "";

    const weekOffPolicy = getEmployeeWeekOffPolicy({
      department: body.department,
      designation: body.designation,
      weekOffType: body.weekOffType,
      weekOffDay: body.weekOffDay,
    });

    const employee = await Employee.create({
      employeeId: nextId,
      name: String(body.name).trim(),
      avatarUrl:
        typeof body.avatarUrl === "string" && body.avatarUrl.trim() ? body.avatarUrl.trim() : undefined,
      email: primaryEmail,
      workEmail,
      personalEmail,
      phone: String(body.phone).trim(),
      gender: body.gender || undefined,
      dateOfBirth: body.dob || body.dateOfBirth || undefined,
      bloodGroup: body.bloodGroup || undefined,
      maritalStatus: body.maritalStatus || undefined,
      address: body.address || undefined,
      panNumber: String(body.pan || body.panNumber || "").toUpperCase().trim() || undefined,
      aadhaarNumber: cleanAadhaar || undefined,
      emergencyContact: emergencyStr
        ? { name: "", relationship: "", phone: emergencyStr }
        : undefined,

      designation: String(body.designation).trim(),
      department: body.department || "Operations",
      branch: body.branch || "Hyderabad",
      weekOffType: weekOffPolicy.mode,
      weekOffDay: weekOffPolicy.defaultDay || "",
      employmentType: body.employmentType || "Full-time",
      reportingManagerId: body.managerId || body.reportingManagerId || undefined,
      status: shouldSendVerification ? "Pending Verification" : isProbation ? "Probation" : "Active",
      joiningDate: body.joiningDate || new Date().toISOString().slice(0, 10),
      probationEndDate,
      probationMonths: isProbation ? probationMonths : 0,

      qualification: body.qualification || undefined,
      institution: body.institution || undefined,
      graduationYear:
        body.graduationYear !== undefined && body.graduationYear !== ""
          ? Number(body.graduationYear)
          : undefined,
      grade: body.grade || undefined,
      education:
        body.qualification || body.institution || body.graduationYear || body.grade
          ? [
              {
                degree: body.qualification || "",
                institution: body.institution || "",
                yearOfPassing: body.graduationYear ? String(body.graduationYear) : "",
                percentageOrCgpa: body.grade || "",
              },
            ]
          : [],

      experienceYears:
        body.experienceYears !== undefined &&
        body.experienceYears !== "" &&
        body.experienceYears !== null
          ? Number(body.experienceYears)
          : undefined,
      previousCompany: body.previousCompany || undefined,
      previousDesignation: body.previousDesignation || undefined,
      skills: body.skills || undefined,
      experience:
        body.previousCompany || body.previousDesignation
          ? [
              {
                companyName: body.previousCompany || "",
                designation: body.previousDesignation || "",
                fromDate: "",
                toDate: "",
              },
            ]
          : [],

      salaryStructureId: body.salaryStructureId || undefined,
      paymentMethod: body.paymentMethod || undefined,

      bankDetails: {
        accountNumber: body.accountNumber || body.bankDetails?.accountNumber || "",
        ifscCode: String(body.ifscCode || body.bankDetails?.ifscCode || "").toUpperCase(),
        bankName: body.bankName || body.bankDetails?.bankName || "",
        panNumber: String(body.pan || body.panNumber || "").toUpperCase(),
        aadhaarNumber: cleanAadhaar || "",
        bankLast4: String(body.accountNumber || body.bankDetails?.accountNumber || "").slice(-4),
      },

      salary: {
        annualCtc,
        monthlyGross,
        basic,
        hra,
        specialAllowance,
        professionalTax: 0,
        epfDeduction: 0,
        esiDeduction: 0,
        tds: 0,
      },

      shift: {
        shiftName: "General Shift",
        startTime: "10:00",
        endTime: "18:30",
        gracePeriodMinutes: 15,
        halfDayThresholdHours: 4.5,
        fullDayHours: 8.5,
      },
    });

    const verificationToken = crypto.randomBytes(32).toString("hex");
    const verificationExpires = new Date(Date.now() + 48 * 3600 * 1000);
    const passwordHash = await bcrypt.hash(loginPassword, 10);

    let user = await User.findOne({ email: loginEmail });
    if (user) {
      user.name = employee.name;
      user.role = userRole;
      user.employeeId = employee.employeeId;
      user.branch = employee.branch;
      user.passwordHash = passwordHash;
      user.initialPassword = loginPassword;
      user.isActive = !shouldSendVerification;
      user.isEmailVerified = !shouldSendVerification;
      user.emailVerificationToken = shouldSendVerification ? verificationToken : undefined;
      user.emailVerificationExpires = shouldSendVerification ? verificationExpires : undefined;
      await user.save();
    } else {
      user = await User.create({
        email: loginEmail,
        passwordHash,
        initialPassword: loginPassword,
        name: employee.name,
        role: userRole,
        employeeId: employee.employeeId,
        branch: employee.branch,
        isActive: !shouldSendVerification,
        isEmailVerified: !shouldSendVerification,
        emailVerificationToken: shouldSendVerification ? verificationToken : undefined,
        emailVerificationExpires: shouldSendVerification ? verificationExpires : undefined,
      });
    }

    await AuditLog.create({
      auditId: `AU-${Date.now()}`,
      user: actor.name || "System",
      userId: actor.userId,
      role: actor.role,
      action: actor.auditAction || "Added Employee & Created Login Credentials",
      module: "Employees",
      record: `${employee.employeeId} - ${employee.name}`,
      outcome: "Success",
      details: `Aadhaar: ${cleanAadhaar ? cleanAadhaar.slice(0, 4) + " **** " + cleanAadhaar.slice(-4) : "N/A"} | Role: ${userRole} | Login: ${loginEmail} | Verification Dispatched: ${shouldSendVerification ? "Yes (gvkdigital01@gmail.com)" : "No"}`,
    });

    let generatedLettersCount = 0;
    try {
      const lettersRes = await ensureOnboardingLettersForEmployee(
        employee,
        actor.name || "HR / Super Admin",
        actor.userId,
        actor.role
      );
      generatedLettersCount = lettersRes.created;
    } catch (docErr) {
      console.warn("[Onboarding Letters Generation Error]", docErr);
    }

    let reconciledAttendanceCount = 0;
    if (!options?.skipBiometric && body.biometricId) {
      const cleanBioId = String(body.biometricId).trim();
      if (cleanBioId) {
        try {
          await BiometricMapping.findOneAndUpdate(
            { deviceId: "DEV-01", biometricId: cleanBioId },
            {
              $set: {
                deviceId: "DEV-01",
                biometricId: cleanBioId,
                employeeId: employee.employeeId,
                employeeName: employee.name,
                status: "Active",
              },
              $setOnInsert: { createdAt: new Date() },
            },
            { upsert: true, new: true }
          );

          reconciledAttendanceCount = await reconcileEmployeePunches(cleanBioId, employee);
        } catch (bioErr) {
          console.warn("[Onboarding Biometric Mapping Error]", bioErr);
        }
      }
    }

    let emailResult: any = null;
    if (shouldSendVerification) {
      const appUrl = getAppUrl(req);
      const verificationUrl = `${appUrl}/verify-email?token=${verificationToken}`;
      const recipient = personalEmail || workEmail || loginEmail;

      emailResult = await sendVerificationEmail({
        name: employee.name,
        toEmail: recipient,
        verificationUrl,
        employeeId: employee.employeeId,
      });
    }

    return NextResponse.json({
      success: true,
      employee,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        isEmailVerified: user.isEmailVerified,
        isActive: user.isActive,
      },
      emailSent: emailResult?.success ?? false,
      emailError: emailResult?.error,
      reconciledAttendanceCount,
      generatedLettersCount,
    });
  } else {
    const store = getMockStore();
    const nextId = generateNextGvkEmployeeId(store.employees.map((e) => e.employeeId));
    const newEmp = {
      employeeId: nextId,
      name: body.name,
      email: primaryEmail,
      workEmail,
      personalEmail,
      phone: body.phone,
      designation: body.designation,
      department: body.department || "Operations",
      branch: body.branch || "Headquarters",
      status: shouldSendVerification ? "Pending Verification" : isProbation ? "Probation" : "Active",
      aadhaarNumber: cleanAadhaar,
      panNumber: body.pan,
      salary: {
        annualCtc,
        monthlyGross,
        basic,
        hra,
        specialAllowance,
        professionalTax: 0,
        epfDeduction: 0,
        esiDeduction: 0,
        tds: 0,
      },
    };
    store.employees.push(newEmp);
    return NextResponse.json({ success: true, employee: newEmp, emailSent: false });
  }
}
