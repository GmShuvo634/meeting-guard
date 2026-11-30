import { NewMeetingForm } from "@/components/new-meeting-form";
import { presetIds, presetInfo } from "@/lib/policy/presets";
import { requireHost } from "@/lib/host/session";

export default async function NewMeetingPage() {
  await requireHost();
  const presets = presetIds.map((id) => ({ id, ...presetInfo[id] }));
  return (
    <div className="mx-auto max-w-2xl">
      <NewMeetingForm presets={presets} />
    </div>
  );
}
