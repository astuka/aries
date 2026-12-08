import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar';
import { AppSidebar } from '@/components/dashboard/app-sidebar';
import { TodosProvider } from '@/hooks/use-todos';
import { UserProvider } from '@/hooks/use-user';
import { ActivityLogProvider } from '@/hooks/use-activity-log';
import { HealthZeroModal } from '@/components/dashboard/health-zero-modal';
import { AutoPuntProvider } from '@/components/dashboard/auto-punt-provider';
import { DailyNotesProvider } from '@/hooks/use-daily-notes';
import { InboxProvider } from '@/hooks/use-inbox';
import { SkillTreeProvider } from '@/hooks/use-skill-tree';
import { Toaster } from '@/components/ui/toaster';
import { DashboardPage } from '@/pages/dashboard';
import { AuthGate } from '@/components/auth/auth-gate';
import { NoteLinksProvider } from '@/hooks/use-note-links';
import { OAuthConsent } from '@/components/auth/oauth-consent';

export function App() {
  // OAuth consent (Supabase OAuth server -> /oauth/consent?authorization_id=...): sign in, then approve/deny.
  if (window.location.pathname.startsWith('/oauth/consent')) {
    return (
      <>
        <AuthGate><OAuthConsent /></AuthGate>
        <Toaster />
      </>
    );
  }
  return (
    <>
    <AuthGate>
    <UserProvider>
      <ActivityLogProvider>
        <TodosProvider>
          <DailyNotesProvider>
            <InboxProvider>
              <SkillTreeProvider>
              <NoteLinksProvider>
                <AutoPuntProvider />
                <SidebarProvider>
                  <div className="flex min-h-screen flex-col bg-background md:flex-row">
                    <AppSidebar />
                    <SidebarInset>
                      <DashboardPage />
                    </SidebarInset>
                  </div>
                  <HealthZeroModal />
                </SidebarProvider>
              </NoteLinksProvider>
              </SkillTreeProvider>
            </InboxProvider>
          </DailyNotesProvider>
        </TodosProvider>
      </ActivityLogProvider>
    </UserProvider>
    </AuthGate>
    <Toaster />
    </>
  );
}
