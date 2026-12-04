import { NewMeetingForm } from "@/components/new-meeting-form";
import { presetIds, presetInfo } from "@/lib/policy/presets";
import { listTenantPolicySets } from "@/lib/policy/service";
import { requireHost } from "@/lib/host/session";

export default async function NewMeetingPage() {
  const host = await requireHost();
  const presets = presetIds.map((id) => ({ id, ...presetInfo[id] }));
  const policySets = (await listTenantPolicySets(host.tenantId)).map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    isDefault: s.isDefault,
  }));
  return (
    <div className="mx-auto max-w-2xl">
      <NewMeetingForm presets={presets} policySets={policySets} />
    </div>
  );
}
