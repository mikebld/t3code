/*
 * Adapted from refurnish (https://github.com/maria-rcks/refurnish), MIT License.
 * Copyright (c) 2026 T3 Tools Inc.
 * Copyright (c) 2026 maria-rcks
 */
import type { EffortDisplay } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react";
import { GaugeIcon } from "lucide-react";
import { useRef } from "react";

import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";
import { describeComposerEffort } from "./ComposerModelEffort";
import { takeOpenTarget, useComposerMenuProps } from "./composerEventScope";
import { TraitsMenuContent, type TraitsSelectionInput } from "./TraitsPicker";
import { useComposerMenuState } from "./useComposerMenuState";

/** The selected model's reasoning level, speed and other options, in a menu of their own. */
export function ComposerReasoningPicker(props: {
  traits: TraitsSelectionInput;
  effortDisplay: EffortDisplay;
  size: ComposerControlSize;
  disabled: boolean;
  hidden: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [open, setOpen] = useComposerMenuState(props.disabled || props.hidden);
  const menuProps = useComposerMenuProps();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { suffix, detail } = describeComposerEffort(
    props.traits,
    props.effortDisplay,
    props.size,
    messages,
  );
  if (!suffix && !detail) return null;
  const label = detail || gt({ context: "heading for model options" })`Options`;
  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => {
        const trigger = triggerRef.current;
        if (takeOpenTarget(trigger) !== "effort" || !isOpen) return;
        const popupId = trigger?.getAttribute("aria-controls");
        const popup = popupId ? trigger?.ownerDocument.getElementById(popupId) : null;
        popup
          ?.querySelector<HTMLElement>('[data-reasoning-options] [aria-checked="true"]')
          ?.focus({ preventScroll: true });
      }}
    >
      <SharedTooltipTrigger
        label={label}
        render={
          <MenuTrigger
            render={
              <ComposerControl
                ref={triggerRef}
                size={props.size}
                disabled={props.disabled}
                aria-label={gt`Reasoning: ${{ detail: label }}`}
                data-composer-shortcut="composer.effort"
                data-composer-fixed-control
                className="group/model-trigger shrink-0 data-popup-open:bg-accent data-popup-open:text-foreground"
              />
            }
          />
        }
      >
        {suffix && props.effortDisplay !== "label" ? null : (
          <ComposerControlIcon icon={GaugeIcon} size={props.size} />
        )}
        {suffix ?? (
          <span data-composer-control-label className="max-w-24 truncate">
            {label}
          </span>
        )}
      </SharedTooltipTrigger>
      <MenuPopup side="top" align="end" className="w-60" {...menuProps}>
        <TraitsMenuContent {...props.traits} />
      </MenuPopup>
    </Menu>
  );
}
