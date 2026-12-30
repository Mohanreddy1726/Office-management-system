"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { BRANCHES, DEPARTMENTS } from "@/lib/data/departments";
import { getEmployeeWeekOffPolicy } from "@/lib/policies";
import { inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertTriangle,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GraduationCap,
  Landmark,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { AvatarUploadField } from "@/components/employees/AvatarUploadField";

type StepNum = 1 | 2 | 3 | 4;

function SelfOnboardingContent() {
  const searchParams = useSearchParams();
  const inviteToken = (searchParams.get("invite") || "").trim();

  const [checkingInvite, setCheckingInvite] = useState(true);
  const [inviteValid, setInviteValid] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [invitedBy, setInvitedBy] = useState("HR Team");

  const [step, setStep] = useState<StepNum>(1);
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    employeeId: string;
    name: string;
    email: string;
    monthlyGross: number;
    annualCtc: number;
    emailSent: boolean;
  } | null>(null);

  // Step 1: Personal & KYC
  const [avatarUrl, setAvatarUrl] = useState("");
  const [name, setName] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [maritalStatus, setMaritalStatus] = useState("");
  const [emergencyContact, setEmergencyContact] = useState("");
  const [aadhaarNumber, setAadhaarNumber] = useState("");
  const [pan, setPan] = useState("");
  const [address, setAddress] = useState("");

  // Step 2: Role, Education & Experience
  const [designation, setDesignation] = useState("");
  const [department, setDepartment] = useState("");
  const [branch, setBranch] = useState("");
  const [employmentType, setEmploymentType] = useState("Full-time");
  const [joiningDate, setJoiningDate] = useState(() => {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  });
  const [qualification, setQualification] = useState("");
  const [institution, setInstitution] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [experienceYears, setExperienceYears] = useState("");
  const [previousCompany, setPreviousCompany] = useState("");
  const [skills, setSkills] = useState("");

  // Step 3: Monthly Salary & Banking
  const [monthlySalary, setMonthlySalary] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifscCode, setIfscCode] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer (NEFT/IMPS)");

  // Step 4: Portal Credentials & Declaration
  const [loginPassword, setLoginPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [declared, setDeclared] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function validate() {
      if (!inviteToken) {
        setInviteValid(false);
        setInviteError("Onboarding link is missing an invite token. Please request a fresh shareable link from HR.");
        setCheckingInvite(false);
        return;
      }
      try {
        const res = await fetch(`/api/onboarding/self?invite=${encodeURIComponent(inviteToken)}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => null);
        if (!cancelled) {
          if (res.ok && json?.valid) {
            setInviteValid(true);
            setInvitedBy(json.issuedByName || "HR Team");
          } else {
            setInviteValid(false);
            setInviteError(json?.error || "This onboarding link has expired or is invalid.");
          }
        }
      } catch {
        if (!cancelled) {
          setInviteValid(false);
          setInviteError("Could not validate invite link. Please check your internet connection and retry.");
        }
      } finally {
        if (!cancelled) setCheckingInvite(false);
      }
    }
    validate();
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const handleAadhaarChange = (val: string) => {
    const raw = val.replace(/\D/g, "").slice(0, 12);
    const parts = [];
    for (let i = 0; i < raw.length; i += 4) parts.push(raw.slice(i, i + 4));
    setAadhaarNumber(parts.join(" "));
  };

  const cleanAadhaar = aadhaarNumber.replace(/\s+/g, "");
  const monthlyNum = Math.max(0, Math.round(Number(monthlySalary) || 0));
  const yearlySalary = monthlyNum * 12;

  const weekOffInfo = useMemo(
    () =>
      getEmployeeWeekOffPolicy({
        department,
        designation,
      }),
    [department, designation]
  );

  const validateStep = (targetStep: StepNum): boolean => {
    if (targetStep === 1) {
      if (name.trim().length < 2) {
        toast.error("Please enter your full legal name.");
        return false;
      }
      if (!personalEmail.trim().includes("@")) {
        toast.error("Please enter a valid personal email address.");
        return false;
      }
      if (phone.trim().length < 8) {
        toast.error("Please enter a valid mobile phone number.");
        return false;
      }
      if (cleanAadhaar.length !== 12) {
        toast.error("Please enter your complete 12-digit Aadhaar Card number.");
        return false;
      }
    }
    if (targetStep === 2) {
      if (designation.trim().length < 2) {
        toast.error("Please enter your designation / job title.");
        return false;
      }
      if (!department) {
        toast.error("Please select your department.");
        return false;
      }
      if (!branch) {
        toast.error("Please select your office branch.");
        return false;
      }
    }
    if (targetStep === 3) {
      if (monthlyNum <= 0) {
        toast.error("Please enter your Monthly Salary (₹).");
        return false;
      }
    }
    return true;
  };

  const goNext = () => {
    if (!validateStep(step)) return;
    setStep((s) => (s < 4 ? ((s + 1) as StepNum) : s));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmit = async () => {
    if (!validateStep(1) || !validateStep(2) || !validateStep(3)) return;
    if (!declared) {
      toast.error("Please confirm that your submitted information is accurate.");
      return;
    }

    const cleanPersonalEmail = personalEmail.trim().toLowerCase();

    setSubmitting(true);
    try {
      const res = await fetch("/api/onboarding/self", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inviteToken,
          avatarUrl: avatarUrl || undefined,
          name: name.trim(),
          personalEmail: cleanPersonalEmail,
          workEmail: cleanPersonalEmail,
          loginEmail: cleanPersonalEmail,
          phone: phone.trim(),
          dob: dob || undefined,
          gender: gender || undefined,
          bloodGroup: bloodGroup || undefined,
          maritalStatus: maritalStatus || undefined,
          emergencyContact: emergencyContact.trim() || undefined,
          aadhaarNumber: cleanAadhaar,
          pan: pan.trim().toUpperCase() || undefined,
          address: address.trim() || undefined,

          designation: designation.trim(),
          department,
          branch,
          employmentType,
          joiningDate,
          qualification: qualification.trim() || undefined,
          institution: institution.trim() || undefined,
          graduationYear: graduationYear ? Number(graduationYear) : undefined,
          experienceYears: experienceYears ? Number(experienceYears) : undefined,
          previousCompany: previousCompany.trim() || undefined,
          skills: skills.trim() || undefined,

          monthlySalary: monthlyNum,
          annualCTC: yearlySalary,
          bankName: bankName.trim() || undefined,
          accountNumber: accountNumber.trim() || undefined,
          ifscCode: ifscCode.trim().toUpperCase() || undefined,
          paymentMethod,
          loginPassword: loginPassword.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "Could not submit onboarding details.");
        return;
      }
      setSubmittedResult({
        employeeId: json.employeeId,
        name: json.name,
        email: json.email,
        monthlyGross: json.monthlyGross || monthlyNum,
        annualCtc: json.annualCtc || yearlySalary,
        emailSent: Boolean(json.emailSent),
      });
      toast.success("Onboarding submitted successfully!");
    } catch (err: any) {
      toast.error(err?.message || "Network error during submission.");
    } finally {
      setSubmitting(false);
    }
  };

  const stepsMeta = [
    { num: 1 as const, label: "Personal", icon: User },
    { num: 2 as const, label: "Role & Skills", icon: Building2 },
    { num: 3 as const, label: "Salary & Bank", icon: Landmark },
    { num: 4 as const, label: "Verify & Submit", icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 via-white to-slate-50 dark:from-background dark:via-background dark:to-muted/20">
      {/* Branded Standalone Top Bar */}
      <header className="sticky top-0 z-20 border-b border-border/80 bg-white/90 backdrop-blur dark:bg-card/90">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-sm">
              GVK
            </div>
            <div>
              <p className="text-sm font-bold text-foreground leading-tight">GVK Edutech Pvt. Ltd.</p>
              <p className="text-[11px] text-muted-foreground leading-tight">Employee Self-Onboarding Portal</p>
            </div>
          </div>
          {inviteValid && !submittedResult && (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Invited by {invitedBy}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
        {checkingInvite ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-10 text-center shadow-sm">
            <Loader2 className="h-7 w-7 animate-spin text-primary mb-3" />
            <p className="text-sm font-semibold text-foreground">Verifying onboarding invite link...</p>
          </div>
        ) : !inviteValid ? (
          <div className="rounded-2xl border border-amber-500/30 bg-card p-6 sm:p-8 text-center shadow-sm space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/10 text-amber-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="text-lg font-bold text-foreground">Invalid or Expired Onboarding Link</h1>
            <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">{inviteError}</p>
            <div className="pt-2">
              <Link href="/login">
                <Button variant="outline" size="sm" className="text-xs">
                  Go to Portal Login
                </Button>
              </Link>
            </div>
          </div>
        ) : submittedResult ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-card p-6 sm:p-8 shadow-sm space-y-5 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h1 className="text-xl font-bold text-foreground">Welcome aboard, {submittedResult.name}!</h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Your employee profile, salary structure, and onboarding letters have been created.
              </p>
            </div>

            <div className="mx-auto max-w-md rounded-xl border border-border bg-muted/30 p-4 text-left text-xs space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Assigned Employee ID:</span>
                <span className="font-mono font-bold text-foreground">{submittedResult.employeeId}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Work & Login Email:</span>
                <span className="font-mono font-medium text-foreground truncate">{submittedResult.email}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Monthly Salary:</span>
                <span className="font-mono font-semibold text-foreground">{inr(submittedResult.monthlyGross)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Yearly Salary (× 12):</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {inr(submittedResult.annualCtc)}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200 max-w-md mx-auto">
              <Mail className="h-4 w-4 mx-auto mb-1 text-blue-600" />
              {submittedResult.emailSent
                ? `We sent an email verification link to ${submittedResult.email}. Click the link in your inbox to activate your account and receive your login details.`
                : `Please contact HR to verify your email (${submittedResult.email}) and activate your portal access.`}
            </div>

            <div>
              <Link href="/login">
                <Button size="sm" className="text-xs px-5">
                  Go to Portal Login
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Step Progress Pills (responsive across 360px mobile to desktop) */}
            <div className="rounded-2xl border border-border bg-card p-3 sm:p-4 shadow-xs">
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                {stepsMeta.map((s) => {
                  const Icon = s.icon;
                  const active = step === s.num;
                  const done = step > s.num;
                  return (
                    <button
                      key={s.num}
                      type="button"
                      onClick={() => {
                        if (s.num < step || validateStep(step)) setStep(s.num);
                      }}
                      className={cn(
                        "flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-xl px-2 py-2 text-[11px] sm:text-xs font-medium transition-all",
                        active
                          ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                          : done
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Icon className="h-3.5 w-3.5 shrink-0" />}
                      <span className="truncate">{s.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Step Card */}
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm space-y-5">
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-foreground">1. Personal & Identity Details</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Your Personal Email will also be used as your official Work Email, Portal Login, and verification target.
                    </p>
                  </div>

                  <AvatarUploadField
                    value={avatarUrl}
                    onChange={setAvatarUrl}
                    name={name}
                    disabled={submitting}
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <FieldBox label="Full Legal Name" required>
                      <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="As per Aadhaar Card"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Personal Email Address" required hint="Also used for Work & Login">
                      <Input
                        type="email"
                        value={personalEmail}
                        onChange={(e) => setPersonalEmail(e.target.value)}
                        placeholder="e.g. yourname@gmail.com"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Mobile Phone Number" required>
                      <Input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="12-Digit Aadhaar Card Number" required>
                      <Input
                        value={aadhaarNumber}
                        onChange={(e) => handleAadhaarChange(e.target.value)}
                        placeholder="XXXX XXXX XXXX"
                        maxLength={14}
                        className="h-10 font-mono text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="PAN Card Number">
                      <Input
                        value={pan}
                        onChange={(e) => setPan(e.target.value.toUpperCase())}
                        placeholder="ABCDE1234F"
                        maxLength={10}
                        className="h-10 font-mono uppercase text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Date of Birth">
                      <Input
                        type="date"
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Gender">
                      <Select value={gender} onValueChange={setGender}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue placeholder="Select gender" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Male">Male</SelectItem>
                          <SelectItem value="Female">Female</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                          <SelectItem value="Prefer not to say">Prefer not to say</SelectItem>
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Blood Group">
                      <Select value={bloodGroup} onValueChange={setBloodGroup}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue placeholder="Select blood group" /></SelectTrigger>
                        <SelectContent>
                          {["O+", "O-", "A+", "A-", "B+", "B-", "AB+", "AB-"].map((b) => (
                            <SelectItem key={b} value={b}>{b}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Marital Status">
                      <Select value={maritalStatus} onValueChange={setMaritalStatus}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue placeholder="Select status" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Single">Single</SelectItem>
                          <SelectItem value="Married">Married</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Emergency Contact (Name & Phone)">
                      <Input
                        value={emergencyContact}
                        onChange={(e) => setEmergencyContact(e.target.value)}
                        placeholder="Parent / Spouse phone"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <div className="sm:col-span-2">
                      <FieldBox label="Current Residential Address">
                        <Textarea
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Full address with city and PIN code"
                          rows={2}
                          className="text-sm sm:text-xs"
                        />
                      </FieldBox>
                    </div>
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-foreground">2. Role, Education & Skills</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Provide your assigned role, branch, and academic/work background.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <FieldBox label="Designation / Job Title" required>
                      <Input
                        value={designation}
                        onChange={(e) => setDesignation(e.target.value)}
                        placeholder="e.g. Digital Marketing Executive"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Department" required>
                      <Select value={department} onValueChange={setDepartment}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue placeholder="Select department" /></SelectTrigger>
                        <SelectContent>
                          {DEPARTMENTS.map((d) => (
                            <SelectItem key={d} value={d}>{d}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Office Branch" required>
                      <Select value={branch} onValueChange={setBranch}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue placeholder="Select branch" /></SelectTrigger>
                        <SelectContent>
                          {BRANCHES.map((b) => (
                            <SelectItem key={b} value={b}>{b}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Employment Type">
                      <Select value={employmentType} onValueChange={setEmploymentType}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Full-time">Full-time</SelectItem>
                          <SelectItem value="Part-time">Part-time</SelectItem>
                          <SelectItem value="Contract">Contract</SelectItem>
                          <SelectItem value="Intern">Intern</SelectItem>
                        </SelectContent>
                      </Select>
                    </FieldBox>
                    <FieldBox label="Joining Date" required>
                      <Input
                        type="date"
                        value={joiningDate}
                        onChange={(e) => setJoiningDate(e.target.value)}
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-2.5 flex items-center gap-2 text-[11px] text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200">
                      <Briefcase className="h-4 w-4 shrink-0 text-blue-600" />
                      <span>Week Off Policy: <strong>{weekOffInfo.label}</strong></span>
                    </div>

                    <div className="sm:col-span-2 pt-2 border-t border-border/60 flex items-center gap-1.5 font-semibold text-foreground">
                      <GraduationCap className="h-4 w-4 text-primary" /> Education & Experience (Optional)
                    </div>
                    <FieldBox label="Highest Qualification">
                      <Input
                        value={qualification}
                        onChange={(e) => setQualification(e.target.value)}
                        placeholder="e.g. B.Tech / MBA / B.Sc"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="College / University">
                      <Input
                        value={institution}
                        onChange={(e) => setInstitution(e.target.value)}
                        placeholder="e.g. JNTU Hyderabad"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Graduation Year">
                      <Input
                        type="number"
                        value={graduationYear}
                        onChange={(e) => setGraduationYear(e.target.value)}
                        placeholder="e.g. 2024"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Prior Experience (Years)">
                      <Input
                        type="number"
                        step="0.5"
                        value={experienceYears}
                        onChange={(e) => setExperienceYears(e.target.value)}
                        placeholder="e.g. 1.5"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Previous Organization">
                      <Input
                        value={previousCompany}
                        onChange={(e) => setPreviousCompany(e.target.value)}
                        placeholder="Optional"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Core Skills">
                      <Input
                        value={skills}
                        onChange={(e) => setSkills(e.target.value)}
                        placeholder="e.g. Meta Ads, Video Editing, Sales"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-foreground">3. Monthly Salary & Bank Account</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Enter your agreed <strong>Monthly Salary</strong>; Yearly Salary (× 12) is calculated automatically.
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>100% Basic Pay structure (Zero PF & Zero ESI deductions).</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <FieldBox label="Monthly Salary (₹)" required hint="Enter your monthly gross pay">
                      <Input
                        type="number"
                        min={1}
                        value={monthlySalary}
                        onChange={(e) => setMonthlySalary(e.target.value)}
                        placeholder="e.g. 25000"
                        className="h-10 text-sm font-mono font-bold sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Yearly Salary / Annual CTC (₹)" hint="Auto-calculated: Monthly Salary × 12">
                      <Input
                        readOnly
                        value={yearlySalary > 0 ? inr(yearlySalary) : "₹0"}
                        className="h-10 text-sm font-mono font-bold bg-muted/40 text-emerald-700 dark:text-emerald-400 sm:h-9 sm:text-xs"
                      />
                    </FieldBox>

                    <FieldBox label="Bank Name">
                      <Input
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. State Bank of India, HDFC Bank"
                        className="h-10 text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Account Number">
                      <Input
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                        placeholder="Bank account digits"
                        className="h-10 font-mono text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="IFSC Code">
                      <Input
                        value={ifscCode}
                        onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                        placeholder="e.g. SBIN0001234"
                        maxLength={11}
                        className="h-10 font-mono uppercase text-sm sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox label="Preferred Payout Method">
                      <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                        <SelectTrigger className="h-10 text-sm sm:h-9 sm:text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Bank Transfer (NEFT/IMPS)">Bank Transfer (NEFT/IMPS)</SelectItem>
                          <SelectItem value="UPI">UPI</SelectItem>
                        </SelectContent>
                      </Select>
                    </FieldBox>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base sm:text-lg font-bold text-foreground">4. Review & Portal Access</h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Confirm your summary below and submit to receive your email verification link.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                    {avatarUrl && (
                      <div className="sm:col-span-2 flex items-center gap-3 pb-2 border-b border-border/60">
                        <img
                          src={avatarUrl}
                          alt={name || "Employee photo"}
                          className="h-12 w-12 rounded-xl object-cover border border-border shrink-0"
                        />
                        <div>
                          <p className="font-semibold text-foreground">{name}</p>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">Profile photo attached</p>
                        </div>
                      </div>
                    )}
                    <div>
                      <span className="text-muted-foreground">Full Name:</span>{" "}
                      <strong className="text-foreground">{name}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Personal & Work Email:</span>{" "}
                      <strong className="font-mono text-foreground">{personalEmail}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Portal Login Email:</span>{" "}
                      <strong className="font-mono text-foreground">{personalEmail}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Role & Dept:</span>{" "}
                      <strong className="text-foreground">{designation} · {department}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Branch:</span>{" "}
                      <strong className="text-foreground">{branch}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Monthly Salary:</span>{" "}
                      <strong className="font-mono text-foreground">{inr(monthlyNum)} / month</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Yearly Salary (× 12):</span>{" "}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">{inr(yearlySalary)} / year</strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <FieldBox
                      label="Work & Portal Login Email"
                      hint="Same as your Step 1 Personal Email address"
                    >
                      <Input
                        type="email"
                        readOnly
                        value={personalEmail}
                        className="h-10 font-mono text-sm bg-muted/40 text-foreground sm:h-9 sm:text-xs"
                      />
                    </FieldBox>
                    <FieldBox
                      label="Choose Portal Password (Optional)"
                      hint="Leave blank to auto-generate a secure temporary password"
                    >
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Input
                            type={showPassword ? "text" : "password"}
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            placeholder="Create a password or click Generate"
                            className="h-10 font-mono text-sm pr-9 sm:h-9 sm:text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-10 sm:h-9 text-xs gap-1 shrink-0"
                          onClick={() => {
                            const rand = `Gvk@${Math.floor(100000 + Math.random() * 900000)}`;
                            setLoginPassword(rand);
                            toast.info(`Generated password: ${rand}`);
                          }}
                        >
                          <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Generate
                        </Button>
                      </div>
                    </FieldBox>
                  </div>

                  <label className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/20 p-3 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={declared}
                      onChange={(e) => setDeclared(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-border"
                    />
                    <span className="text-muted-foreground leading-relaxed">
                      I confirm that the personal, KYC, salary, and bank account details entered above are accurate. A verification link will be sent to <strong className="font-mono text-foreground">{personalEmail || "my email"}</strong>.
                    </span>
                  </label>
                </div>
              )}

              {/* Navigation Footer (responsive mobile full-width + desktop split) */}
              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-3 border-t border-border">
                {step > 1 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep((s) => (s - 1) as StepNum)}
                    className="h-10 sm:h-9 w-full sm:w-auto gap-1.5 text-xs"
                  >
                    <ChevronLeft className="h-4 w-4" /> Previous Step
                  </Button>
                ) : (
                  <div className="hidden sm:block" />
                )}

                {step < 4 ? (
                  <Button
                    type="button"
                    onClick={goNext}
                    className="h-10 sm:h-9 w-full sm:w-auto gap-1.5 text-xs font-semibold"
                  >
                    Continue <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="h-10 sm:h-9 w-full sm:w-auto gap-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" /> Submitting...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Complete Onboarding
                      </>
                    )}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function FieldBox({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label className="block text-[11px] font-semibold text-foreground">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>
      {children}
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export default function SelfOnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      }
    >
      <SelfOnboardingContent />
    </Suspense>
  );
}
