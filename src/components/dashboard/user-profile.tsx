
import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useSidebar } from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Settings, Eraser, History, Bug, LogOut, KeyRound } from 'lucide-react';
import { AgentAccessDialog } from "./agent-access-dialog";
import { signOut } from "@/components/auth/auth-gate";
import { useUser } from "@/hooks/use-user";
import { Skeleton } from "../ui/skeleton";
import { useSkillTree } from "@/hooks/use-skill-tree";
import { useToast } from "@/hooks/use-toast";
import { SnapshotsDialog } from "./snapshots-dialog";
import { DecayNeglectDebugModal } from "./decay-neglect-debug-modal";

export function UserProfile() {
  const { state } = useSidebar();
  const { user, isLoading } = useUser();
  const { resetAllDecay } = useSkillTree();
  const { toast } = useToast();
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [debugModalOpen, setDebugModalOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);

  const handleResetDecay = () => {
    try {
      resetAllDecay();
    } catch (error) {
      toast({
        title: "Reset Error",
        description: "An error occurred while resetting decay.",
        variant: "destructive",
      });
    }
  }

  if (isLoading) {
    return <UserProfileSkeleton collapsed={state === 'collapsed'}/>;
  }


  if (state === "collapsed") {
    return (
      <>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="mx-auto h-9 w-9 rounded-full p-0 pointer-coarse:h-11 pointer-coarse:w-11" title="Profile and settings">
                  <Avatar className="h-8 w-8">
                      <AvatarImage src={user.avatarUrl} alt={user.name} data-ai-hint="user avatar" />
                      <AvatarFallback>{user.name.charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
              </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-56">
            <DropdownMenuLabel className="font-normal">
              <div className="flex flex-col space-y-1">
                <p className="text-sm font-medium leading-none">{user.name}</p>
                <p className="text-xs leading-none text-muted-foreground">
                  {user.email}
                </p>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem>
              <Settings className="mr-2 h-4 w-4" />
              <span>Settings</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleResetDecay}>
              <Eraser className="mr-2 h-4 w-4" />
              <span>Reset All Decay</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSnapshotsOpen(true)}>
              <History className="mr-2 h-4 w-4" />
              <span>Snapshots</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDebugModalOpen(true)}>
              <Bug className="mr-2 h-4 w-4" />
              <span>Decay/Neglect Debug</span>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setAgentOpen(true)}>
              <KeyRound className="mr-2 h-4 w-4" />
              <span>Agent access</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => signOut()}>
              <LogOut className="mr-2 h-4 w-4" />
              <span>Sign out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <SnapshotsDialog open={snapshotsOpen} onOpenChange={setSnapshotsOpen} />
        <DecayNeglectDebugModal open={debugModalOpen} onOpenChange={setDebugModalOpen} />
      <AgentAccessDialog open={agentOpen} onOpenChange={setAgentOpen} />
      </>
    );
  }

  return (
    <>
      <div className="flex items-center gap-3 p-2">
        <Avatar className="h-10 w-10">
          <AvatarImage src={user.avatarUrl} alt={user.name} data-ai-hint="user avatar" />
          <AvatarFallback>{user.name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="flex-1 truncate">
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full">
              <Settings className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleResetDecay}>
              <Eraser className="mr-2 h-4 w-4" />
              Reset All Decay
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSnapshotsOpen(true)}>
              <History className="mr-2 h-4 w-4" />
              Snapshots
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDebugModalOpen(true)}>
              <Bug className="mr-2 h-4 w-4" />
              Decay/Neglect Debug
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setAgentOpen(true)}>
              <KeyRound className="mr-2 h-4 w-4" />
              <span>Agent access</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => signOut()}>
              <LogOut className="mr-2 h-4 w-4" />
              <span>Sign out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <SnapshotsDialog open={snapshotsOpen} onOpenChange={setSnapshotsOpen} />
      <DecayNeglectDebugModal open={debugModalOpen} onOpenChange={setDebugModalOpen} />
      <AgentAccessDialog open={agentOpen} onOpenChange={setAgentOpen} />
    </>
  );
}

function UserProfileSkeleton({ collapsed }: { collapsed: boolean }) {
  if (collapsed) {
    return (
      <div className="p-2">
        <Skeleton className="h-8 w-8 rounded-full" />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 p-2">
      <Skeleton className="h-10 w-10 rounded-full" />
      <div className="flex-1 space-y-1">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-3 w-32" />
      </div>
    </div>
  );
}
