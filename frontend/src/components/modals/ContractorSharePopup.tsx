import { ActionRow } from "../ui/blocks";
import { PrintIcon, WhatsAppIcon } from "../ui/icons";
import { Group, GroupLabel, SecondaryButton, Sheet } from "../ui/kit";

/**
 * Share or print a contractor's points: choose what goes in (totals only, or the full breakdown),
 * then how it leaves (WhatsApp or print). A sheet like every other task; swipe down or Cancel closes it.
 */
export function ContractorSharePopup({ title, onFormat, onCancel }: {
  title: string;
  onFormat: (mode: "summary" | "full", channel: "whatsapp" | "print") => void;
  onCancel: () => void;
}) {
  return (
    <Sheet z={60} onClose={onCancel}
      title={<span className="block whitespace-normal text-[22px] leading-7">Share {title}</span>}
      footer={<SecondaryButton size="lg" onClick={onCancel}>Cancel</SecondaryButton>}>
      <p className="text-[16px] leading-6 text-mute">Choose what to include, then how to send it.</p>

      <GroupLabel>Points and totals only</GroupLabel>
      <Group>
        <ActionRow icon={<WhatsAppIcon size={20} />} label="Send on WhatsApp" onClick={() => onFormat("summary", "whatsapp")} />
        <ActionRow icon={<PrintIcon size={20} />} label="Print" onClick={() => onFormat("summary", "print")} />
      </Group>

      <GroupLabel>Full breakdown (cement, saria, items)</GroupLabel>
      <Group>
        <ActionRow icon={<WhatsAppIcon size={20} />} label="Send on WhatsApp" onClick={() => onFormat("full", "whatsapp")} />
        <ActionRow icon={<PrintIcon size={20} />} label="Print" onClick={() => onFormat("full", "print")} />
      </Group>
      <div className="h-3" />
    </Sheet>
  );
}
