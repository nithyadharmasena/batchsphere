"use client";

import * as React from "react";
import { ArrowUpDown, ChevronLeft, ChevronRight, Eye, Search, Shield } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import {
  formatSurveyAnswer,
  type QuestionStatistics,
  type RespondentSubmission,
  type SurveyQuestionItem,
} from "@/lib/surveys/responses";

const PAGE_SIZE = 20;

interface Props {
  surveyTitle: string;
  isAnonymous: boolean;
  anonymousAuditMode?: boolean;
  totalRawResponses: number;
  questions: SurveyQuestionItem[];
  submissions: RespondentSubmission[];
  statistics: QuestionStatistics[];
  loadError?: string | null;
}

type SortField = "respondent" | "submittedAt" | "updatedAt";

export function SurveyResponsesViewer({
  surveyTitle,
  isAnonymous,
  anonymousAuditMode = false,
  totalRawResponses,
  questions,
  submissions,
  statistics,
  loadError,
}: Props) {
  const [search, setSearch] = React.useState("");
  const [sortField, setSortField] = React.useState<SortField>("submittedAt");
  const [sortAsc, setSortAsc] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [selectedSubmission, setSelectedSubmission] = React.useState<RespondentSubmission | null>(
    null
  );

  const sortedQuestions = React.useMemo(
    () => [...questions].sort((a, b) => a.sort_order - b.sort_order),
    [questions]
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions
      .filter((s) => {
        if (!q) return true;
        return (
          s.displayLabel.toLowerCase().includes(q) ||
          (s.registrationNumber ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === "respondent") {
          const left = a.registrationNumber ?? a.displayLabel;
          const right = b.registrationNumber ?? b.displayLabel;
          cmp = left.localeCompare(right);
        } else if (sortField === "submittedAt") {
          cmp = a.submittedAt.localeCompare(b.submittedAt);
        } else {
          cmp = a.updatedAt.localeCompare(b.updatedAt);
        }
        return sortAsc ? cmp : -cmp;
      });
  }, [submissions, search, sortField, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === "respondent");
    }
    setPage(1);
  };

  const earliestSubmission =
    submissions.length > 0
      ? submissions.reduce(
          (min, s) => (s.submittedAt < min ? s.submittedAt : min),
          submissions[0].submittedAt
        )
      : null;

  const latestUpdate =
    submissions.length > 0
      ? submissions.reduce(
          (max, s) => (s.updatedAt > max ? s.updatedAt : max),
          submissions[0].updatedAt
        )
      : null;

  if (loadError) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-destructive">
          Failed to load survey responses: {loadError}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {anonymousAuditMode && (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Shield className="h-4 w-4 text-primary" />
          <span>
            Anonymous survey — visible exclusively to the Batch Owner. Other roles are blocked from
            viewing these responses.
          </span>
        </div>
      )}

      {isAnonymous && (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <Shield className="h-4 w-4 text-primary" />
          <span>
            This survey is anonymous. Respondent identities are masked and never resolved from
            student records.
          </span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Answer Entries</CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-2xl">{totalRawResponses}</CardTitle>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              {isAnonymous ? "Anonymous Submissions" : "Unique Respondents"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CardTitle className="text-2xl">{submissions.length}</CardTitle>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>First Submission</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-medium">
              {earliestSubmission ? formatDateTime(earliestSubmission) : "—"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Latest Update</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-medium">
              {latestUpdate ? formatDateTime(latestUpdate) : "—"}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold tracking-tight">Question Statistics</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {statistics.map((stat, idx) => (
            <Card key={stat.questionId}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm">
                    Q{idx + 1}. {stat.questionText}
                  </CardTitle>
                  <Badge variant="outline" className="shrink-0 text-xs">
                    {stat.responseCount} responses
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {(stat.questionType === "single_choice" ||
                  stat.questionType === "multiple_choice") && (
                  <div className="space-y-2">
                    {stat.optionCounts.map((item) => (
                      <div key={item.option} className="space-y-1">
                        <div className="flex justify-between">
                          <span>{item.option}</span>
                          <span className="text-muted-foreground">
                            {item.count} ({item.percentage}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary"
                            style={{ width: `${Math.min(100, item.percentage)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {stat.questionType === "rating" && (
                  <p className="text-sm font-semibold">
                    Average Rating:{" "}
                    {stat.ratingAverage !== null ? `${stat.ratingAverage.toFixed(2)} / 5` : "—"}
                  </p>
                )}

                {stat.questionType === "text" && (
                  <p className="text-muted-foreground">
                    Free-text responses collected. Open individual responses below to read answers.
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold tracking-tight">Submitted Responses</h2>
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={isAnonymous ? "Filter anonymous entries..." : "Search by reg no or name..."}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-8"
            />
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              {!isAnonymous && (
                <TableHead>
                  <button
                    type="button"
                    onClick={() => toggleSort("respondent")}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                  >
                    Reg No <ArrowUpDown className="h-3 w-3" />
                  </button>
                </TableHead>
              )}
              <TableHead>{isAnonymous ? "Entry" : "Student Name"}</TableHead>
              <TableHead>Completion</TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("submittedAt")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Submitted <ArrowUpDown className="h-3 w-3" />
                </button>
              </TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={() => toggleSort("updatedAt")}
                  className="inline-flex items-center gap-1 hover:text-foreground"
                >
                  Last Updated <ArrowUpDown className="h-3 w-3" />
                </button>
              </TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={isAnonymous ? 5 : 6}
                  className="py-10 text-center text-muted-foreground"
                >
                  {submissions.length === 0
                    ? "No responses have been submitted for this survey yet."
                    : "No matching responses found."}
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((s) => (
                <TableRow key={s.entryKey}>
                  {!isAnonymous && (
                    <TableCell className="font-mono text-xs">
                      {s.registrationNumber ?? "—"}
                    </TableCell>
                  )}
                  <TableCell className="font-medium">{s.displayLabel}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {s.answeredCount} / {s.totalQuestions} questions
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(s.submittedAt)}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDateTime(s.updatedAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedSubmission(s)}
                    >
                      <Eye className="h-3.5 w-3.5" /> View Response
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Page {page} of {totalPages} ({filtered.length} entries)
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog
        open={selectedSubmission !== null}
        onOpenChange={(open) => !open && setSelectedSubmission(null)}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{surveyTitle} — Response Details</DialogTitle>
          </DialogHeader>
          {selectedSubmission && (
            <div className="space-y-4 text-sm">
              <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-muted-foreground">Respondent: </span>
                  <span className="font-medium">
                    {isAnonymous
                      ? selectedSubmission.displayLabel
                      : selectedSubmission.registrationNumber
                        ? `${selectedSubmission.fullName} (${selectedSubmission.registrationNumber})`
                        : selectedSubmission.displayLabel}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Completion: </span>
                  <span className="font-medium">
                    {selectedSubmission.answeredCount} / {selectedSubmission.totalQuestions}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Submitted: </span>
                  <span>{formatDateTime(selectedSubmission.submittedAt)}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Last Updated: </span>
                  <span>{formatDateTime(selectedSubmission.updatedAt)}</span>
                </div>
              </div>

              <div className="space-y-3">
                {sortedQuestions.map((q, idx) => {
                  const raw = selectedSubmission.answersByQuestionId[q.id];
                  const formatted = formatSurveyAnswer(q.question_type, raw);
                  const unanswered = raw === undefined || raw === null;
                  return (
                    <div key={q.id} className="space-y-1 rounded-md border p-3">
                      <p className="text-xs font-medium text-muted-foreground">
                        Question {idx + 1} · {q.question_type.replace(/_/g, " ")}
                      </p>
                      <p className="font-medium">{q.question_text}</p>
                      <p className={unanswered ? "text-xs italic text-muted-foreground" : "text-sm"}>
                        {formatted}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
