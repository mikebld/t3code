import type { ProviderOptionSelection } from "@t3tools/contracts/model";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderModel } from "@t3tools/contracts/server";
import { createModelCapabilities } from "@t3tools/shared/model";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { ComposerReasoningPicker } from "./ComposerReasoningPicker";
import { markOpenToEffort } from "./composerEventScope";

const models: ReadonlyArray<ServerProviderModel> = [
  {
    slug: "with-levels",
    name: "With levels",
    isCustom: false,
    capabilities: createModelCapabilities({
      optionDescriptors: [
        {
          id: "mode",
          label: "Mode",
          type: "select",
          currentValue: "code",
          options: [
            { id: "code", label: "Code" },
            { id: "plan", label: "Plan" },
          ],
        },
        {
          id: "reasoningEffort",
          label: "Reasoning",
          type: "select",
          currentValue: "medium",
          options: [
            { id: "low", label: "Low" },
            { id: "medium", label: "Medium" },
            { id: "high", label: "High" },
          ],
        },
      ],
    }),
  },
  {
    slug: "plain",
    name: "Plain",
    isCustom: false,
    capabilities: createModelCapabilities({ optionDescriptors: [] }),
  },
];

function Picker({ model }: { model: string }) {
  const [options, setOptions] = useState<ReadonlyArray<ProviderOptionSelection>>([]);
  return (
    <div className="mt-96">
      <ComposerReasoningPicker
        traits={{
          provider: ProviderDriverKind.make("codex"),
          instanceId: ProviderInstanceId.make("codex"),
          models,
          model,
          modelOptions: options,
          onModelOptionsChange: (next) => setOptions(next ?? []),
        }}
        effortDisplay="label"
        size="sm"
        disabled={false}
        hidden={false}
      />
    </div>
  );
}

it("changes the reasoning level from its own menu", async () => {
  await using screen = await render(<Picker model="with-levels" />, { router: false });
  const trigger = screen.getByRole("button", { name: /^Reasoning: .*Medium/ });
  await trigger.click();
  await page.getByRole("menuitemradio", { name: "High" }).click();
  await expect.element(screen.getByRole("button", { name: /^Reasoning: .*High/ })).toBeVisible();
});

it("focuses the current level when the effort shortcut opens it", async () => {
  await using screen = await render(<Picker model="with-levels" />, { router: false });
  const trigger = screen.getByRole("button", { name: /^Reasoning: .*Medium/ }).element();
  if (!(trigger instanceof HTMLElement)) throw new Error("No trigger");
  markOpenToEffort(trigger);
  trigger.click();
  await expect.element(page.getByRole("menuitemradio", { name: "Medium" })).toHaveFocus();
});

it("shows nothing for a model without options", async () => {
  await using screen = await render(<Picker model="plain" />, { router: false });
  await expect.element(screen.getByRole("button")).not.toBeInTheDocument();
});
