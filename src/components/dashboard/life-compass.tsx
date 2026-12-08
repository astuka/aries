
import { useDailyNotes } from "@/hooks/use-daily-notes";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Compass } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

export function LifeCompass() {
    const { notes, compass } = useDailyNotes();
    const { toast } = useToast();

    const handleGenerateCompass = () => {
        // AI generation not yet available in desktop version (requires BYOK setup)
        toast({
            title: "Coming Soon",
            description: "AI-powered Life Compass generation will be available in a future update with BYOK API key support.",
        });
    };

    return (
        <Card className="mb-8">
            <CardHeader>
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Compass className="h-6 w-6 text-primary" />
                        <CardTitle>Your Life Compass</CardTitle>
                    </div>
                    <div className="flex items-center gap-4">
                        <Badge variant="secondary" className="text-sm">
                            {notes.length} Daily Notes
                        </Badge>
                        <Button
                            onClick={handleGenerateCompass}
                            disabled={notes.length === 0}
                            size="sm"
                        >
                            <Compass className="mr-2 h-4 w-4" />
                            Generate Life Compass
                        </Button>
                    </div>
                </div>
                <CardDescription>
                    Generate a personalized summary of your life based on your daily reflection notes. This will create insights about what you value, where to improve, and what to work towards.
                </CardDescription>
            </CardHeader>
            <CardContent>
                {compass ? (
                    <div className="space-y-4">
                        <div className="rounded-lg border bg-muted/50 p-6">
                            <div className="prose prose-sm max-w-none dark:prose-invert">
                                <p className="whitespace-pre-wrap text-sm leading-relaxed">
                                    {compass.summary}
                                </p>
                            </div>
                        </div>
                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                            <span>Generated from {compass.notesCount} daily notes</span>
                            <span>Created on {new Date(compass.createdAt).toLocaleDateString()}</span>
                        </div>
                    </div>
                ) : (
                    <div className="text-center py-8 text-muted-foreground">
                        <Compass className="h-12 w-12 mx-auto mb-4 opacity-50" />
                        <p className="text-sm">No Life Compass yet.</p>
                        <p className="text-xs mt-2">
                            Complete daily notes and click "Generate Life Compass" to create your personalized guidance.
                        </p>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
