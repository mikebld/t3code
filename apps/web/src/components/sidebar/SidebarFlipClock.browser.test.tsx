import appCss from "../../index.css?inline";
import { describe, expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { SidebarMenu, SidebarMenuItem, SidebarProvider } from "../ui/sidebar";
import { SidebarFlipClock } from "./SidebarFlipClock";

function FooterRow({ width }: { readonly width: number }) {
  return (
    <SidebarProvider>
      <style>{appCss}</style>
      <div data-testid="row" style={{ width }}>
        <SidebarMenu className="@container/sidebar-utility flex-row items-center">
          <SidebarFlipClock />
          <SidebarMenuItem className="ml-auto shrink-0">
            <div data-testid="update" className="size-8" />
          </SidebarMenuItem>
        </SidebarMenu>
      </div>
    </SidebarProvider>
  );
}

describe("SidebarFlipClock", () => {
  it("sits against the trailing update control instead of floating mid-row", async () => {
    await using screen = await render(<FooterRow width={349} />);
    const clock = screen.getByRole("button").element().getBoundingClientRect();
    const update = screen.getByTestId("update").element().getBoundingClientRect();
    expect(update.left - clock.right).toBe(4);
  });

  it("hides in a narrow sidebar and leaves the update control on the right edge", async () => {
    await using screen = await render(<FooterRow width={240} />);
    const row = screen.getByTestId("row").element().getBoundingClientRect();
    const update = screen.getByTestId("update").element().getBoundingClientRect();
    expect(screen.container.querySelector("button")?.checkVisibility()).toBe(false);
    expect(update.right).toBe(row.right);
  });
});
