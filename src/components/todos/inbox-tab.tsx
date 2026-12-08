
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Plus, Link } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useTodos } from "@/hooks/use-todos";

export function InboxTab() {
  const [newTodoTitle, setNewTodoTitle] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [isProcessingUrls, setIsProcessingUrls] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);
  const { toast } = useToast();
  const { addTodo } = useTodos();

  // Function to fetch webpage title from URL
  const fetchPageTitle = async (url: string): Promise<string> => {
    try {
      // Add protocol if missing
      const fullUrl = url.startsWith('http') ? url : `https://${url}`;
      
      // Use a CORS proxy to fetch the page content
      const proxyUrl = `https://api.allorigins.win/get?url=${encodeURIComponent(fullUrl)}`;
      const response = await fetch(proxyUrl);
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      
      const data = await response.json();
      const html = data.contents;
      
      // Extract title from HTML
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      if (titleMatch && titleMatch[1]) {
        return titleMatch[1].trim();
      }
      
      // Fallback: use the URL as title
      return new URL(fullUrl).hostname;
    } catch (error) {
      console.error('Error fetching page title:', error);
      // Fallback: use the URL as title
      try {
        const fullUrl = url.startsWith('http') ? url : `https://${url}`;
        return new URL(fullUrl).hostname;
      } catch {
        return url;
      }
    }
  };

  const handleAddTodo = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTodoTitle.trim()) {
      toast({
        variant: "destructive",
        title: "Oh no!",
        description: "Todo title cannot be empty.",
      });
      return;
    }

    addTodo(newTodoTitle, undefined, isUrgent);

    toast({
      title: "Todo Added",
      description: isUrgent 
        ? `"${newTodoTitle}" has been added as urgent and is ready to work on!`
        : `"${newTodoTitle}" is ready for cleanup.`,
    });

    setNewTodoTitle("");
    setIsUrgent(false);
  };

  const handleAddFromUrls = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) {
      toast({
        variant: "destructive",
        title: "Oh no!",
        description: "Please enter at least one URL.",
      });
      return;
    }

    setIsProcessingUrls(true);
    const urls = urlInput
      .split('\n')
      .map(url => url.trim())
      .filter(url => url.length > 0);

    let successCount = 0;
    let errorCount = 0;

    try {
      for (const url of urls) {
        try {
          const title = await fetchPageTitle(url);
          const fullUrl = url.startsWith('http') ? url : `https://${url}`;
          
          // Add todo with title and URL
          addTodo(title, fullUrl, isUrgent);
          successCount++;
        } catch (error) {
          console.error(`Error processing URL ${url}:`, error);
          errorCount++;
        }
      }

      if (successCount > 0) {
        toast({
          title: "Tasks Added",
          description: `Successfully added ${successCount} task${successCount > 1 ? 's' : ''} from URLs${isUrgent ? ' as urgent tasks' : ''}.`,
        });
      }

      if (errorCount > 0) {
        toast({
          variant: "destructive",
          title: "Some URLs Failed",
          description: `Failed to process ${errorCount} URL${errorCount > 1 ? 's' : ''}.`,
        });
      }

      setUrlInput("");
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Error",
        description: "Failed to process URLs. Please try again.",
      });
    } finally {
      setIsProcessingUrls(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Inbox</CardTitle>
        <CardDescription>
          Quickly add new tasks here. You can categorize them later in the "Cleanup" tab.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Quick Add Section */}
        <div>
          <h3 className="text-sm font-medium mb-2">Quick Add</h3>
          <form onSubmit={handleAddTodo} className="space-y-3">
            <div className="flex items-center gap-2">
              <Input
                placeholder="e.g., Learn about Next.js Server Actions"
                value={newTodoTitle}
                onChange={(e) => setNewTodoTitle(e.target.value)}
              />
              <Button type="submit">
                <Plus className="h-4 w-4 mr-2" /> Add Task
              </Button>
            </div>
            <div className="flex items-center space-x-2">
              <Switch
                id="urgent-toggle"
                checked={isUrgent}
                onCheckedChange={setIsUrgent}
              />
              <Label htmlFor="urgent-toggle" className="text-sm">
                Urgent (due today, medium difficulty & priority)
              </Label>
            </div>
          </form>
        </div>

        {/* Add via URL Section */}
        <div>
          <h3 className="text-sm font-medium mb-2">Add via URL</h3>
          <form onSubmit={handleAddFromUrls} className="space-y-3">
            <Textarea
              placeholder="Enter URLs, one per line:&#10;https://example.com&#10;https://another-site.com"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              rows={4}
              className="resize-none"
            />
            <Button 
              type="submit" 
              disabled={isProcessingUrls || !urlInput.trim()}
              className="w-full"
            >
              <Link className="h-4 w-4 mr-2" />
              {isProcessingUrls ? "Processing URLs..." : "Add Tasks"}
            </Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}
