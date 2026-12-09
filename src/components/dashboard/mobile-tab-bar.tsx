// Phone navigation: a bottom tab bar with the four everyday views plus "More" (a bottom sheet with
// the other views, Search, Inbox, health and the profile menu). Safe-area aware; the active tab
// wears its view's accent colour. iPad / desktop keep the left icon rail instead.
import { useEffect, useState } from 'react';
import { MoreHorizontal, Search, Inbox, Eraser, History, Bug, KeyRound, LogOut, ChevronRight, Network, ListTodo } from 'lucide-react';
import { motion } from 'motion/react';
import { NAV_EVENT, readView, viewLink, type AppView } from '@/lib/app-nav';
import { SkillTimerSheetRow, useRunningTimer } from './skill-timer-badge';
import { fmtShort } from '@/lib/skill-timer';
import { VIEWS } from '@/lib/views';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useUser } from '@/hooks/use-user';
import { useSkillTree } from '@/hooks/use-skill-tree';
import { useInbox } from '@/hooks/use-inbox';
import { useToast } from '@/hooks/use-toast';
import { signOut } from '@/components/auth/auth-gate';
import { GlobalSearchModal } from './global-search-modal';
import { InboxModal } from './inbox-modal';
import { SnapshotsDialog } from './snapshots-dialog';
import { DecayNeglectDebugModal } from './decay-neglect-debug-modal';
import { AgentAccessDialog } from './agent-access-dialog';
import { PotentialDamageCalculator } from './potential-damage-calculator';
import { FinalHealthCalculator } from './final-health-calculator';
import type { SkillNodeType } from '@/lib/types';

/** Views that get their own tab on phones; the rest live in the More sheet. */
export const PHONE_TABS: AppView[] = ['factory', 'deck', 'schedule', 'library'];

export function useCurrentView(): AppView {
  const [view, setView] = useState<AppView>(readView);
  useEffect(() => {
    const sync = () => setView(readView());
    window.addEventListener(NAV_EVENT, sync);
    window.addEventListener('popstate', sync);
    return () => { window.removeEventListener(NAV_EVENT, sync); window.removeEventListener('popstate', sync); };
  }, []);
  return view;
}

type DialogKey = 'search' | 'inbox' | 'snapshots' | 'debug' | 'agent' | null;

export function MobileTabBar() {
  const view = useCurrentView();
  const [moreOpen, setMoreOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogKey>(null);
  const active = view === 'tree' ? 'factory' : view === 'tasks' ? 'deck' : view;
  const inMore = !PHONE_TABS.includes(active);
  const moreView = inMore ? VIEWS.find(v => v.id === active) : undefined;
  const { items: inboxItems } = useInbox();
  const { addNode, updateNode } = useSkillTree();

  // open a dialog after the sheet has closed, so focus/scroll-lock hand over cleanly
  const openDialog = (k: Exclude<DialogKey, null>) => { setMoreOpen(false); setTimeout(() => setDialog(k), 180); };
  // A view row/tab as a real link: plain tap navigates in-app, middle/Ctrl+click or long-press "Open in New Tab" opens a tab.
  const link = (id: AppView) => viewLink(id, {}, () => setMoreOpen(false));
  const timer = useRunningTimer();

  const addFromInbox = (name: string, cat: SkillNodeType, url?: string | null) => {
    const id = addNode(cat, 0, 0, name);
    if (id && url) updateNode(id, { url });
  };

  return (
    <>
      <nav
        aria-label="Views"
        data-testid="mobile-tab-bar"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-black/60 bg-[hsl(var(--sidebar-background))] shadow-[0_-10px_24px_-14px_hsl(0_0%_0%/0.9)]"
        style={{ height: 'var(--app-tabbar-h)', paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingLeft: 'env(safe-area-inset-left, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}
      >
        <div className="mx-auto flex h-[58px] max-w-xl items-stretch">
          {PHONE_TABS.map(id => {
            const v = VIEWS.find(x => x.id === id)!;
            return <TabButton key={id} id={id} label={v.label} Icon={v.icon} on={active === id} link={viewLink(id)} />;
          })}
          <TabButton
            id={moreView?.id ?? 'more'}
            label={moreView ? moreView.label : 'More'}
            Icon={moreView?.icon ?? MoreHorizontal}
            on={inMore || moreOpen}
            onClick={() => setMoreOpen(true)}
            badge={inboxItems.length > 0 && !inMore ? inboxItems.length : undefined}
            timer={timer && active !== 'skills' ? fmtShort(timer.ms) : undefined}
          />
        </div>
      </nav>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="space-y-4 border-black/60 bg-[hsl(var(--sidebar-background))] px-4 pt-7" data-testid="more-sheet">
          <div aria-hidden className="absolute left-1/2 top-2.5 h-[5px] w-10 -translate-x-1/2 rounded-full bg-muted-foreground/40" />
          <SheetHeader className="text-left">
            <SheetTitle className="font-display text-xl">More</SheetTitle>
            <SheetDescription className="sr-only">Other views, search, inbox and your profile</SheetDescription>
          </SheetHeader>

          <SkillTimerSheetRow onNavigate={() => setMoreOpen(false)} />

          <div className="grid grid-cols-2 gap-2">
            <QuickButton icon={<Search className="h-5 w-5" />} label="Search" onClick={() => openDialog('search')} />
            <QuickButton icon={<Inbox className="h-5 w-5" />} label="Inbox" count={inboxItems.length} onClick={() => openDialog('inbox')} />
          </div>

          <div className="overflow-hidden rounded-xl border border-black/50 bg-card">
            {VIEWS.filter(v => !PHONE_TABS.includes(v.id)).map(v => {
              const Icon = v.icon;
              const on = active === v.id;
              return (
                <a
                  key={v.id}
                  data-view={v.id}
                  {...link(v.id)}
                  aria-current={on ? 'page' : undefined}
                  className="relative flex min-h-[56px] w-full items-center gap-3 border-b border-black/40 px-4 text-left last:border-b-0 active:bg-white/5"
                >
                  <span aria-hidden className={cn('absolute inset-y-2 left-0 w-[3px] rounded-r-full', on ? 'bg-view-accent' : 'bg-transparent')} />
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[hsl(var(--view-accent)/0.16)] view-accent"><Icon className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block font-display text-[17px] leading-tight', on && 'view-accent')}>{v.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{v.hint}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </a>
              );
            })}
          </div>

          <div className="flex items-center justify-around rounded-xl border border-black/50 bg-card px-3 py-3">
            <PotentialDamageCalculator expanded />
            <FinalHealthCalculator expanded />
          </div>

          <ProfileBlock onOpen={openDialog} />

          <div className="flex gap-2 text-sm">
            <a {...link('tree')} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-black/50 text-muted-foreground active:bg-white/5">
              <Network className="h-4 w-4" />Old tree
            </a>
            <a {...link('tasks')} className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-black/50 text-muted-foreground active:bg-white/5">
              <ListTodo className="h-4 w-4" />Old task list
            </a>
          </div>
        </SheetContent>
      </Sheet>

      <GlobalSearchModal isOpen={dialog === 'search'} onClose={() => setDialog(null)} />
      <InboxModal open={dialog === 'inbox'} onOpenChange={o => !o && setDialog(null)} onAddToMap={addFromInbox} />
      <SnapshotsDialog open={dialog === 'snapshots'} onOpenChange={o => !o && setDialog(null)} />
      <DecayNeglectDebugModal open={dialog === 'debug'} onOpenChange={o => !o && setDialog(null)} />
      <AgentAccessDialog open={dialog === 'agent'} onOpenChange={o => !o && setDialog(null)} />
    </>
  );
}

function TabButton({ id, label, Icon, on, onClick, link, badge, timer }: {
  id: string; label: string; Icon: React.ComponentType<{ className?: string }>; on: boolean; badge?: number; timer?: string;
  onClick?: () => void; link?: ReturnType<typeof viewLink>;
}) {
  // View tabs are <a href> (new-tab friendly); "More" opens a sheet, so it stays a button.
  const Tag = (link ? 'a' : 'button') as 'a';
  return (
    <Tag
      {...(link ?? { type: 'button', onClick } as Record<string, unknown>)}
      data-view={id}
      data-tab={id}
      aria-current={on ? 'page' : undefined}
      className={cn(
        'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 pt-1 transition-colors active:scale-95',
        on ? 'text-[hsl(var(--view-accent))]' : 'text-sidebar-foreground/55',
      )}
    >
      {on && (
        <motion.span
          layoutId="tab-pill"
          aria-hidden
          className="absolute top-0 h-[3px] w-9 rounded-b-full bg-[hsl(var(--view-accent))] shadow-[0_0_10px_hsl(var(--view-accent)/0.7)]"
          transition={{ type: 'spring', stiffness: 500, damping: 34 }}
        />
      )}
      <span className={cn('relative flex h-8 w-12 items-center justify-center rounded-full transition-colors', on && 'bg-[hsl(var(--view-accent)/0.14)]')}>
        <Icon className="h-[22px] w-[22px]" />
        {badge !== undefined && (
          <span className="absolute -right-0.5 -top-0.5 min-w-[17px] rounded-full bg-primary px-1 text-center text-[10px] font-bold leading-[17px] text-primary-foreground">{badge > 99 ? '99+' : badge}</span>
        )}
        {timer !== undefined && (
          <span data-view="skills" data-testid="tab-timer" aria-label={`Practice timer running: ${timer}`}
            className="absolute -left-2 -top-1 rounded-full bg-[hsl(var(--view-accent))] px-1 text-[9.5px] font-bold leading-[15px] tabular-nums text-[oklch(0.15_0.02_285)] shadow-[0_0_8px_hsl(var(--view-accent)/0.8)]">{timer}</span>
        )}
      </span>
      <span className="max-w-full truncate px-0.5 font-display text-[11px] leading-none tracking-wide">{label}</span>
    </Tag>
  );
}

function QuickButton({ icon, label, onClick, count }: { icon: React.ReactNode; label: string; onClick: () => void; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="tactile flex min-h-[52px] items-center gap-3 rounded-xl border border-black/50 bg-card px-4 text-left text-[15px] active:bg-white/5"
    >
      <span className="text-primary">{icon}</span>
      <span className="flex-1">{label}</span>
      {!!count && <span className="rounded-full bg-primary px-2 text-xs font-bold leading-5 text-primary-foreground">{count}</span>}
    </button>
  );
}

function ProfileBlock({ onOpen }: { onOpen: (k: 'snapshots' | 'debug' | 'agent') => void }) {
  const { user, isLoading } = useUser();
  const { resetAllDecay } = useSkillTree();
  const { toast } = useToast();
  const resetDecay = () => {
    try { resetAllDecay(); }
    catch { toast({ title: 'Reset Error', description: 'An error occurred while resetting decay.', variant: 'destructive' }); }
  };
  const rows: Array<{ icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }> = [
    { icon: <Eraser className="h-4 w-4" />, label: 'Reset all decay', onClick: resetDecay },
    { icon: <History className="h-4 w-4" />, label: 'Snapshots', onClick: () => onOpen('snapshots') },
    { icon: <Bug className="h-4 w-4" />, label: 'Decay/neglect debug', onClick: () => onOpen('debug') },
    { icon: <KeyRound className="h-4 w-4" />, label: 'Agent access', onClick: () => onOpen('agent') },
    { icon: <LogOut className="h-4 w-4" />, label: 'Sign out', onClick: () => signOut(), danger: true },
  ];
  return (
    <div className="overflow-hidden rounded-xl border border-black/50 bg-card" data-testid="mobile-profile">
      <div className="flex items-center gap-3 border-b border-black/40 px-4 py-3">
        <Avatar className="h-10 w-10">
          {!isLoading && <AvatarImage src={user.avatarUrl} alt={user.name} />}
          <AvatarFallback>{isLoading ? '…' : user.name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{isLoading ? 'Loading…' : user.name}</p>
          <p className="truncate text-sm text-muted-foreground">{isLoading ? '' : user.email}</p>
        </div>
      </div>
      <div className="grid grid-cols-2">
        {rows.map((r, i) => (
          <button
            key={r.label}
            type="button"
            onClick={r.onClick}
            className={cn(
              'flex min-h-[48px] items-center gap-2.5 border-black/40 px-4 text-left text-sm active:bg-white/5',
              i % 2 === 0 && 'border-r', i < rows.length - (rows.length % 2 === 0 ? 2 : 1) && 'border-b',
              i === rows.length - 1 && rows.length % 2 === 1 && 'col-span-2 border-r-0',
              r.danger ? 'text-red-300' : 'text-foreground/85',
            )}
          >
            <span className={r.danger ? 'text-red-400' : 'text-muted-foreground'}>{r.icon}</span>{r.label}
          </button>
        ))}
      </div>
    </div>
  );
}
