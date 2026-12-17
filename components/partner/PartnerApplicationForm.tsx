"use client";

import * as React from "react";
import { submitPartnerApplicationAction, type PartnerApplicationFormState } from "@/lib/field-services/partner-actions";
import { SERVICE_CATEGORIES } from "@/lib/field-services/partners-core";
import { Field, cardClass, focus, hintClass, inputClass, labelClass, primaryButton } from "./ui";

const start: PartnerApplicationFormState = { error: null, sent: false, values: {}, serviceCategories: [] };
const area = `min-h-24 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#1678CC] ${focus}`;

export function PartnerApplicationForm() {
  const [state, submit, pending] = React.useActionState(submitPartnerApplicationAction, start);
  const v = state.values;
  const errorRef = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => { if (state.error) errorRef.current?.focus(); }, [state.error]);

  if (state.sent) {
    return (
      <section className={cardClass} role="status">
        <h2 className="font-outfit text-xl font-black text-[#041635]">Application received</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Thank you. We will review the application and reply to the business contact email. If it is approved, the first organisation administrator will receive a link to set their password and sign in.
        </p>
      </section>
    );
  }

  return (
    <form action={submit} className="space-y-6" noValidate>
      {state.error && (
        <p ref={errorRef} role="alert" tabIndex={-1} className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800">{state.error}</p>
      )}
      <fieldset className={`${cardClass} space-y-4`} disabled={pending}>
        <legend className="font-outfit text-xl font-black text-[#041635]">Organisation</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="organisationName" label="Organisation name"><input id="organisationName" name="organisationName" required maxLength={160} defaultValue={v.organisationName} className={inputClass} autoComplete="organization" /></Field>
          <Field id="registrationNumber" label="Business registration number (optional)"><input id="registrationNumber" name="registrationNumber" maxLength={80} defaultValue={v.registrationNumber} className={inputClass} /></Field>
          <Field id="country" label="Country"><input id="country" name="country" required maxLength={2} defaultValue={v.country || "GB"} className={inputClass} autoComplete="country" /></Field>
          <Field id="website" label="Website (optional)"><input id="website" name="website" type="url" maxLength={300} defaultValue={v.website} placeholder="https://" className={inputClass} /></Field>
        </div>
        <Field id="registeredAddress" label="Registered address"><textarea id="registeredAddress" name="registeredAddress" required minLength={10} maxLength={400} rows={3} defaultValue={v.registeredAddress} className={area} autoComplete="street-address" /></Field>
        <fieldset className="space-y-2">
          <legend className={labelClass}>Partner type (choose all that apply)</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {SERVICE_CATEGORIES.map((c) => (
              <label key={c} className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 px-3 text-sm text-slate-800">
                <input type="checkbox" name="serviceCategories" value={c} defaultChecked={state.serviceCategories.includes(c)} className="h-4 w-4 accent-[#1678CC]" />
                {c}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>

      <fieldset className={`${cardClass} space-y-4`} disabled={pending}>
        <legend className="font-outfit text-xl font-black text-[#041635]">Contacts</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="businessContactName" label="Business contact name"><input id="businessContactName" name="businessContactName" required maxLength={120} defaultValue={v.businessContactName} className={inputClass} autoComplete="name" /></Field>
          <Field id="businessContactEmail" label="Business contact email"><input id="businessContactEmail" name="businessContactEmail" type="email" required maxLength={254} defaultValue={v.businessContactEmail} className={inputClass} autoComplete="email" /></Field>
          <Field id="businessContactPhone" label="Business contact phone (optional)"><input id="businessContactPhone" name="businessContactPhone" type="tel" maxLength={40} defaultValue={v.businessContactPhone} className={inputClass} /></Field>
          <Field id="financeContactName" label="Finance contact name (optional)"><input id="financeContactName" name="financeContactName" maxLength={120} defaultValue={v.financeContactName} className={inputClass} /></Field>
          <Field id="financeContactEmail" label="Finance contact email (optional)"><input id="financeContactEmail" name="financeContactEmail" type="email" maxLength={254} defaultValue={v.financeContactEmail} className={inputClass} /></Field>
          <Field id="serviceDeliveryContactName" label="Service delivery contact name (optional)"><input id="serviceDeliveryContactName" name="serviceDeliveryContactName" maxLength={120} defaultValue={v.serviceDeliveryContactName} className={inputClass} /></Field>
          <Field id="serviceDeliveryContactEmail" label="Service delivery contact email (optional)"><input id="serviceDeliveryContactEmail" name="serviceDeliveryContactEmail" type="email" maxLength={254} defaultValue={v.serviceDeliveryContactEmail} className={inputClass} /></Field>
        </div>
      </fieldset>

      <fieldset className={`${cardClass} space-y-4`} disabled={pending}>
        <legend className="font-outfit text-xl font-black text-[#041635]">Commercial and delivery requirements</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="expectedJobVolume" label="Expected job volume (optional)"><input id="expectedJobVolume" name="expectedJobVolume" maxLength={500} defaultValue={v.expectedJobVolume} placeholder="For example: a few visits a month" className={inputClass} /></Field>
          <Field id="requiredServiceLevels" label="Required service levels (optional)"><input id="requiredServiceLevels" name="requiredServiceLevels" maxLength={2000} defaultValue={v.requiredServiceLevels} className={inputClass} /></Field>
        </div>
        <Field id="geographicRequirements" label="Geographic requirements (optional)"><textarea id="geographicRequirements" name="geographicRequirements" maxLength={2000} rows={2} defaultValue={v.geographicRequirements} className={area} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="billingPreferences" label="Billing preferences (optional)"><textarea id="billingPreferences" name="billingPreferences" maxLength={2000} rows={2} defaultValue={v.billingPreferences} className={area} /></Field>
          <Field id="commercialRequirements" label="Commercial requirements (optional)"><textarea id="commercialRequirements" name="commercialRequirements" maxLength={2000} rows={2} defaultValue={v.commercialRequirements} className={area} /></Field>
        </div>
        <Field id="insuranceCompliance" label="Insurance and compliance obligations (optional)" hint="Public liability, professional indemnity, security clearances or customer onboarding requirements."><textarea id="insuranceCompliance" name="insuranceCompliance" maxLength={4000} rows={3} defaultValue={v.insuranceCompliance} className={area} /></Field>
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-slate-800">
          <input type="checkbox" name="purchaseOrderRequired" defaultChecked={v.purchaseOrderRequired === "yes"} className="h-4 w-4 accent-[#1678CC]" />
          A purchase order is required on invoices
        </label>
        <p className={hintClass}>Submitting this form does not create an account or approve a partner. CYVRIX reviews every application.</p>
      </fieldset>

      <button type="submit" disabled={pending} className={primaryButton}>{pending ? "Submitting" : "Submit application"}</button>
    </form>
  );
}
