
import { useUser } from "@/hooks/use-user";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Heart } from "lucide-react";

export default function ProfilePage() {
    const { user } = useUser();

    return (
        <main className="p-4 md:p-8 pt-6">
            <h2 className="font-headline text-3xl font-bold tracking-tight mb-8">
              Your Persona
            </h2>
            <Card>
                <CardHeader>
                    <CardTitle>Profile Overview</CardTitle>
                    <CardDescription>
                        Track your progress through the Skill Tree. Complete tasks, routines, and habits to gain health.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="flex items-center gap-4 p-4 rounded-lg bg-muted">
                        <Heart className="h-8 w-8 text-green-500 fill-green-500" />
                        <div>
                            <p className="text-2xl font-bold">{user.health}</p>
                            <p className="text-sm text-muted-foreground">Current Health</p>
                        </div>
                    </div>
                    <div className="text-center text-muted-foreground py-4">
                        <p className="text-sm">
                            Visit the Skill Tree to track your goals, skills, routines, tasks, and habits.
                            Complete them to earn health rewards!
                        </p>
                    </div>
                </CardContent>
            </Card>
        </main>
    );
}
