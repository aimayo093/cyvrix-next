import { redirect } from "next/navigation";

/** Partners use the same single sign-in as every other CYVRIX account. */
export default function PartnerLoginPage() {
  redirect("/login");
}
