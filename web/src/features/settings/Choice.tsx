import { Button } from "../../components/ui";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { useText } from "../../app/locale/text";
import { Icon } from "../../components/Icon";
export function Choice({
  label,
  options,
  value,
  preview,
  onChange,
}: {
  label: string;
  options: string[];
  value: string;
  preview?: (option: string) => ReactNode;
  onChange: (value: string) => void;
}) {
  const tr = useText();
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" className="choice" title={tr(label)}>
          {tr(value)}
          <Icon name="down" size={12} />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ui-popup settingsChoice"
          aria-labelledby={undefined}
          aria-label={tr(label)}
          align="end"
          sideOffset={4}
          collisionPadding={8}
        >
          {options.map((v) => (
            <DropdownMenu.Item className="ui-menu-item" key={v} onSelect={() => onChange(v)}>
              <span style={{ flex: 1 }}>{tr(v)}</span>
              {preview?.(v)}
              <span className="w-3.5 shrink-0">{value === v && <Icon name="check" size={14} />}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
