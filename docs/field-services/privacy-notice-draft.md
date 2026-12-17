# Privacy notice addition: engineers who register (draft for founder sign-off)

**Status:** draft, 16 December 2026. Not legal advice; have it checked with the
other items in `01-assessment.md` section 6.

The published privacy policy is the CMS copy in **Admin → Legal pages**
(`DECISIONS.md` §3). Registration stays closed until a published policy
contains the heading below on its own line, and no note to the founder left in it, even with `FIELD_SERVICES_ENABLED` set. Publishing a
change to the policy emails every account holder (`DECISIONS.md` §19).

---

## Proposed section (to add to the privacy policy, before "Who we share it with")

Engineers who register with us

If you register with the CYVRIX Engineer Network, we hold what you give us so
we can decide whether we can offer you work, and contact you about it.

What we hold: your name, email address and phone number; your job title,
experience, skills and certifications; your town, the first half of your
postcode, how far you travel and when you are available; how you would like to
be engaged and what you expect to be paid; your business details if you have a
business; your CV and any certificates or insurance documents you upload; and
the history of your application, including our reviewers' notes. If we offer you
jobs: your answers, the times you tell us you are travelling, on site and
finished, your reports and photos of the work, any expenses you claim with their
receipts, and what we owe and have paid you. If you send us invoices: the
name, address, invoice number and any VAT number you put on them, their date, the
jobs and amounts they cover, our answer, and when we paid them with the payment
reference. We keep the messages you and we send
each other in the app, and when each was read. We also record
whether the Cyvrix Engineer app has been installed, so we stop reminding you. If
you turn on notifications, we hold the address your browser gives us for sending
them to that phone.

What we do not ask for at this stage: your full address, identity or
right-to-work documents, or bank details. The app does not track your location:
it records the time when you press a button, not where you are. When you add a
photo of your work or a receipt, we remove the location your phone may have
stored in it.

Why, and our lawful basis: to take steps at your request before we agree to
work together, and our legitimate interest in checking that the people we send
to our clients are suitable. We may confirm a certification with whoever issued
it.

Who sees it: our administrators. A person makes every decision about your
application; none is made automatically. We do not give your details to a
client without telling you first, and we do not pass them to any AI provider. If
you turn on notifications, they are delivered by the company that makes your
browser or phone, such as Google, Apple, Mozilla or Microsoft. They are encrypted,
so that company cannot read them. Signing out stops them on that phone. We delete
the address when you turn them off or sign out. If we or you end your sign-in another
way, for example when you reset your password, nothing more is sent to that phone and
we delete the address after about 30 days. If you are only signed out because time has
passed, notifications carry on for about 30 days, then stop and the address is deleted.

How long we keep it: if you never confirm your email address, your registration
is deleted after 30 days. If you withdraw, or we do not accept your application
or later close it, we delete your account, application and documents 12 months
after that. If we reopen your application in that time, it is not deleted then;
if it is closed again, the 12 months start again from that date. If you do not
finish your application, we delete it 12 months after it was last changed. While we are reviewing your application, and while you are
accepted to work with us, we keep it. You can ask us to delete it sooner.

If you have done jobs for us, we keep the record of that work after your account
is deleted: your name, the times you recorded, your reports and photos, your
expense claims and receipts, your invoices, and what we paid you. We need it to answer
questions about the work and to keep proper business and tax records. We do not
delete your account while we still owe you money or have not answered a claim.
Messages are deleted with your account.

Your rights: you can ask for a copy of what we hold, ask us to correct or
delete it, or ask for a decision about you to be looked at again, using the
contact details in this policy.

---

## Before publishing

- The 12 months is the founder's decision of 16 December 2026. The daily job does
  the deleting (`APPLICATION_RETENTION_MONTHS` in `lib/field-services/core.ts`):
  change the two together.
- Photos can show people on a customer's site. Engineers are asked to keep them
  out, and an administrator can delete a photo. Ask the adviser whether customers
  should be told that engineers photograph the work.
- Messages cannot be deleted one at a time, so a request to delete one needs
  us to change the database by hand. Ask the adviser whether messages about a job
  should be kept with the record of the work instead of going with the account.
- The companies that deliver notifications may be outside the UK. Ask the adviser
  whether the policy's wording on transfers covers them.
- How long records of work done are kept has no end date in the software yet.
  Ask the adviser what period to state, then add it here, to the
  daily job and to `/engineer-network`, which says it will be given before
  registration opens.
- "We do not pass them to any AI provider" is true of what is built. It must be
  changed before any agent is given engineer data.
