

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useDailyNotes } from "@/hooks/use-daily-notes";
import { CheckCircle2, BookOpen, Plus, Trash2, SkipForward } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type DailyNoteSession = {
  selectedQuestions: Array<{ id: string; question: string }>;
  currentIndex: number;
  isActive: boolean;
  answeredCount: number;
  skippedCount: number;
};

interface DailyNotesModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DailyNotesModal({ open, onOpenChange }: DailyNotesModalProps) {
  const { questions, addQuestion, deleteQuestion, addNote, hasCompletedToday, getTodaysNotes } = useDailyNotes();
  const [questionInput, setQuestionInput] = useState("");
  const [answerInput, setAnswerInput] = useState("");
  const [session, setSession] = useState<DailyNoteSession>({
    selectedQuestions: [],
    currentIndex: 0,
    isActive: false,
    answeredCount: 0,
    skippedCount: 0,
  });
  const { toast } = useToast();

  const todaysNotes = getTodaysNotes();
  const hasStartedToday = hasCompletedToday();

  const handleAddQuestions = () => {
    if (!questionInput.trim()) return;

    const lines = questionInput.split('\n').filter(line => line.trim() !== '');
    lines.forEach(line => {
      addQuestion(line.trim());
    });

    toast({
      title: "Questions added",
      description: `${lines.length} question(s) added successfully.`,
    });

    setQuestionInput("");
  };

  const handleStartSession = () => {
    if (questions.length === 0) {
      toast({
        title: "No questions available",
        description: "Please add some daily questions first.",
        variant: "destructive",
      });
      return;
    }

    // Randomly select up to 10 unique questions
    const shuffled = [...questions].sort(() => Math.random() - 0.5);
    const selected = shuffled.slice(0, Math.min(10, questions.length));

    setSession({
      selectedQuestions: selected,
      currentIndex: 0,
      isActive: true,
      answeredCount: 0,
      skippedCount: 0,
    });
    setAnswerInput("");
  };

  const handleSaveAnswer = () => {
    if (!answerInput.trim()) {
      toast({
        title: "Answer required",
        description: "Please write an answer before saving.",
        variant: "destructive",
      });
      return;
    }

    const currentQuestion = session.selectedQuestions[session.currentIndex];
    addNote(currentQuestion.question, answerInput.trim());

    toast({
      title: "Answer saved",
      description: "Your daily note has been saved.",
    });

    moveToNextQuestion(true);
  };

  const handleSkip = () => {
    moveToNextQuestion(false);
  };

  const moveToNextQuestion = (wasAnswered: boolean) => {
    const nextIndex = session.currentIndex + 1;
    
    if (nextIndex >= session.selectedQuestions.length) {
      // Session complete
      setSession({
        ...session,
        isActive: false,
        answeredCount: session.answeredCount + (wasAnswered ? 1 : 0),
        skippedCount: session.skippedCount + (wasAnswered ? 0 : 1),
      });
      
      toast({
        title: "Daily note complete!",
        description: `You answered ${session.answeredCount + (wasAnswered ? 1 : 0)} question(s) today.`,
      });
    } else {
      // Move to next question
      setSession({
        ...session,
        currentIndex: nextIndex,
        answeredCount: session.answeredCount + (wasAnswered ? 1 : 0),
        skippedCount: session.skippedCount + (wasAnswered ? 0 : 1),
      });
      setAnswerInput("");
    }
  };

  const currentQuestion = session.isActive ? session.selectedQuestions[session.currentIndex] : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-hidden bg-slate-900 border-slate-700 text-white">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="flex items-center gap-2 text-white">
              <BookOpen className="h-5 w-5" />
              Daily Notes
            </DialogTitle>
            {hasStartedToday && (
              <Badge variant="secondary" className="flex items-center gap-2 bg-slate-800 text-slate-300">
                <CheckCircle2 className="h-4 w-4" />
                Completed Today
              </Badge>
            )}
          </div>
          <DialogDescription className="text-slate-400">
            Reflect on your day with thoughtful questions
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue={session.isActive ? "session" : "start"} className="w-full">
          <TabsList className="grid w-full grid-cols-3 bg-slate-800">
            <TabsTrigger value="start" disabled={session.isActive} className="data-[state=active]:bg-slate-700">Start</TabsTrigger>
            <TabsTrigger value="session" disabled={!session.isActive} className="data-[state=active]:bg-slate-700">Session</TabsTrigger>
            <TabsTrigger value="manage" disabled={session.isActive} className="data-[state=active]:bg-slate-700">Manage</TabsTrigger>
          </TabsList>

          {/* Start Tab */}
          <TabsContent value="start" className="mt-4">
            <div className="space-y-4">
              <Button
                onClick={handleStartSession}
                disabled={questions.length === 0}
                className="w-full bg-blue-600 hover:bg-blue-500"
                size="lg"
              >
                <BookOpen className="mr-2 h-5 w-5" />
                Start Daily Note ({questions.length} questions available)
              </Button>

              {todaysNotes.length > 0 && (
                <>
                  <Separator className="bg-slate-700" />
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium text-slate-300">Today's Notes ({todaysNotes.length})</h4>
                    <ScrollArea className="h-[300px] rounded-md border border-slate-700 p-4 bg-slate-800/50">
                      <div className="space-y-4">
                        {todaysNotes.map((note) => (
                          <div key={note.id} className="space-y-2">
                            <p className="text-sm font-medium text-blue-400">{note.question}</p>
                            <p className="text-sm text-slate-400 whitespace-pre-wrap">
                              {note.answer}
                            </p>
                            <Separator className="my-2 bg-slate-700" />
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  </div>
                </>
              )}
            </div>
          </TabsContent>

          {/* Session Tab */}
          <TabsContent value="session" className="mt-4">
            {currentQuestion && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-300">
                    Question {session.currentIndex + 1} of {session.selectedQuestions.length}
                  </span>
                  <div className="flex gap-2 text-xs text-slate-500">
                    <span>Answered: {session.answeredCount}</span>
                    <span>•</span>
                    <span>Skipped: {session.skippedCount}</span>
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-slate-800 border border-slate-700">
                  <p className="text-lg font-medium text-white">{currentQuestion.question}</p>
                </div>

                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-300">Your Answer</label>
                  <Textarea
                    placeholder="Write your thoughts here..."
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    rows={8}
                    className="resize-none bg-slate-800 border-slate-700 text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="flex gap-2">
                  <Button
                    onClick={handleSaveAnswer}
                    disabled={!answerInput.trim()}
                    className="flex-1 bg-blue-600 hover:bg-blue-500"
                  >
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Save & Continue
                  </Button>
                  <Button
                    onClick={handleSkip}
                    variant="outline"
                    className="flex-1 border-slate-600 text-slate-300 hover:bg-slate-800"
                  >
                    <SkipForward className="mr-2 h-4 w-4" />
                    Skip
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>

          {/* Manage Tab */}
          <TabsContent value="manage" className="mt-4">
            <div className="space-y-4">
              <div className="space-y-2">
                <Textarea
                  placeholder="What am I grateful for today?&#10;What did I learn today?&#10;What could I have done better?"
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  rows={4}
                  className="resize-none bg-slate-800 border-slate-700 text-white placeholder:text-slate-500"
                />
                <Button
                  onClick={handleAddQuestions}
                  disabled={!questionInput.trim()}
                  className="w-full bg-blue-600 hover:bg-blue-500"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add Questions
                </Button>
              </div>

              <Separator className="bg-slate-700" />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium text-slate-300">Your Questions ({questions.length})</h4>
                </div>
                <ScrollArea className="h-[250px] rounded-md border border-slate-700 p-4 bg-slate-800/50">
                  {questions.length === 0 ? (
                    <p className="text-sm text-slate-500 text-center py-8">
                      No questions yet. Add some above to get started!
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {questions.map((q) => (
                        <div
                          key={q.id}
                          className="flex items-start justify-between gap-2 p-2 rounded-md hover:bg-slate-700 transition-colors"
                        >
                          <p className="text-sm flex-1 text-slate-300">{q.question}</p>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteQuestion(q.id)}
                            className="h-8 w-8 p-0 flex-shrink-0 text-slate-500 hover:text-red-400 hover:bg-slate-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

