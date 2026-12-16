import Link from "next/link";
import { EngineerAppRuntime } from "@/components/engineer/EngineerAppRuntime";
import { serviceWorkerAllowed } from "@/lib/field-services/switch";
import { InstallGuide } from "@/components/engineer/InstallGuide";
import { OutsideShell, textLinkClass } from "@/components/engineer/ui";

export const metadata = { title: "Install the app" };

/** The link in the welcome email. Open to anyone: it installs an empty app, and signing in is still needed.
 *  The same page for everyone, so it does not know who is installing: that is recorded when they first open the app. */
export default function InstallPage() {
  return (
    <>
      <EngineerAppRuntime useWorker={serviceWorkerAllowed} />
      <OutsideShell
        title="Install Cyvrix Engineer"
        intro="It comes straight from us, so there is nothing to find in an app store. It is optional: everything also works in your browser."
      >
        <InstallGuide />
        <p className="text-base text-slate-300">
          <Link href="/engineer-app" className={textLinkClass}>Carry on in the browser</Link>
        </p>
      </OutsideShell>
    </>
  );
}
