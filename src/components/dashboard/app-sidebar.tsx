import {
  Sidebar,
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarRail,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { UserProfile } from "@/components/dashboard/user-profile";
import { SidebarNav } from "@/components/dashboard/sidebar-nav";
import { SearchButton } from "@/components/dashboard/search-button";
import { Stars } from 'lucide-react';
import { PotentialDamageCalculator } from "./potential-damage-calculator";
import { FinalHealthCalculator } from "./final-health-calculator";
import { useSidebar } from "@/components/ui/sidebar";

export function AppSidebar() {
  const { state } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      <SidebarRail />
      <SidebarHeader>
        <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                    <Stars className="h-8 w-8 text-primary shrink-0" />
                    {state !== "collapsed" && (
                      <h1 className="font-headline text-xl font-semibold">Aries</h1>
                    )}
                </div>
            </div>
        </div>
        <SearchButton />
      </SidebarHeader>
      <SidebarContent>
        <SidebarNav />
      </SidebarContent>
      <SidebarFooter>
        <Separator className="my-2" />
        <div className="px-2 pb-2 space-y-2">
          <PotentialDamageCalculator />
          <FinalHealthCalculator />
        </div>
        <UserProfile />
      </SidebarFooter>
    </Sidebar>
  );
}
