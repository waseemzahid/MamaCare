"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { error?: string } | undefined;

export async function staffLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return login(formData, "staff");
}

export async function adminLogin(_prev: LoginState, formData: FormData): Promise<LoginState> {
  return login(formData, "admin");
}

async function login(formData: FormData, portal: "staff" | "admin"): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { error: "Incorrect email or password." };

  const { data: adminRow } = await supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  const isAdmin = Boolean(adminRow);

  if (portal === "staff" && isAdmin) {
    await supabase.auth.signOut();
    return { error: "This account signs in at the admin login." };
  }
  if (portal === "admin" && !isAdmin) {
    await supabase.auth.signOut();
    return { error: "Incorrect email or password." };
  }

  redirect(portal === "admin" ? "/admin/mfa" : "/dashboard");
}

export async function signOut(formData: FormData) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect(formData.get("portal") === "admin" ? "/admin/login" : "/login");
}
