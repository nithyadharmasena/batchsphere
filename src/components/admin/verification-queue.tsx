"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, ChevronUp, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  triggerDeclineFeedback,
  triggerFailureFeedback,
  triggerSuccessFeedback,
} from "@/components/ui/success-feedback";
import type { Student, VerificationStatus } from "@/types/database";

type SortField =
  | "registration_number"
  | "full_name"
  | "district"
  | "created_at"
  | "verification_status";
type Decision = "approve" | "reject";
type BulkResult = {
  updated?: number;
  skipped?: number;
  failed?: number;
  failures?: Array<{ id: string; reason: string }>;
  updatedIds?: string[];
  error?: string;
};

const PAGE_SIZE = 25;

function isActionable(student: Student) {
  return student.verification_status === "pending" || student.verification_status === "unverified";
}

function displayStatus(status: VerificationStatus) {
  return status === "unverified" ? "Pending" : status;
}

function getVerificationErrorMessage(status: number, error: unknown) {
  if (typeof error === "string") {
    const message = error.trim();
    if (
      message &&
      !/[\r\n]/.test(message) &&
      !/\b(?:stack trace|SQLSTATE|at\s+\w+\s*\()/i.test(message)
    ) {
      if (status === 403 && message.toLowerCase() === "forbidden") {
        return "You do not have permission to perform this action.";
      }
      return message.slice(0, 320);
    }
  }

  if (status === 401) return "Your session has expired. Sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 409) return "This verification request has already been processed.";
  return "The verification request could not be completed. Please try again.";
}

export function VerificationQueue({ initialPending }: { initialPending: Student[] }) {
  const router = useRouter();
  const processingRef = React.useRef(false);
  const [items, setItems] = React.useState(initialPending);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = React.useState(false);
  const [pendingDecision, setPendingDecision] = React.useState<Decision | null>(null);
  const [rejectionReason, setRejectionReason] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [registrationSearch, setRegistrationSearch] = React.useState("");
  const [nameSearch, setNameSearch] = React.useState("");
  const [sortField, setSortField] = React.useState<SortField>("created_at");
  const [sortAscending, setSortAscending] = React.useState(false);
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    setItems(initialPending);
    setSelectedIds((previous) => {
      const actionableIds = new Set(initialPending.filter(isActionable).map((student) => student.id));
      return new Set([...previous].filter((id) => actionableIds.has(id)));
    });
  }, [initialPending]);

  const filteredSortedItems = React.useMemo(() => {
    const registration = registrationSearch.trim().toLocaleLowerCase();
    const name = nameSearch.trim().toLocaleLowerCase();

    return items
      .filter((student) => {
        const matchesStatus =
          statusFilter === "all" ||
          (statusFilter === "pending" && isActionable(student)) ||
          student.verification_status === statusFilter;
        const matchesRegistration = student.registration_number
          .toLocaleLowerCase()
          .includes(registration);
        const matchesName = student.full_name.toLocaleLowerCase().includes(name);
        return matchesStatus && matchesRegistration && matchesName;
      })
      .sort((left, right) => {
        const leftValue = left[sortField] ?? "";
        const rightValue = right[sortField] ?? "";
        const comparison =
          sortField === "created_at"
            ? String(leftValue).localeCompare(String(rightValue))
            : String(leftValue).localeCompare(String(rightValue), undefined, {
                sensitivity: "base",
                numeric: true,
              });
        return sortAscending ? comparison : -comparison;
      });
  }, [items, nameSearch, registrationSearch, sortAscending, sortField, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSortedItems.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filteredSortedItems.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE
  );
  const selectablePageItems = pageItems.filter(isActionable);
  const allPageSelected =
    selectablePageItems.length > 0 &&
    selectablePageItems.every((student) => selectedIds.has(student.id));
  const selectedCount = selectedIds.size;

  React.useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAscending((ascending) => !ascending);
    } else {
      setSortField(field);
      setSortAscending(true);
    }
    setPage(1);
  };

  const renderSortHeader = (field: SortField, label: string) => {
    const active = sortField === field;
    return (
      <TableHead aria-sort={active ? (sortAscending ? "ascending" : "descending") : "none"}>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded aurora-ring"
          onClick={() => toggleSort(field)}
        >
          {label}
          {active ? (
            sortAscending ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )
          ) : (
            <ChevronDown className="h-3.5 w-3.5 opacity-35" aria-hidden="true" />
          )}
        </button>
      </TableHead>
    );
  };

  const handleDecision = async (studentId: string, approve: boolean) => {
    if (processingRef.current) return;
    processingRef.current = true;
    setBusyId(studentId);
    try {
      const res = await fetch(`/api/admin/verification/${studentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: approve ? "approve" : "reject" }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (!res.ok) {
        triggerFailureFeedback({
          title: "Verification Failed!",
          description: getVerificationErrorMessage(res.status, body.error),
          durationMs: 5000,
        });
        return;
      }

      const verification_status = approve ? "verified" : "rejected";
      setItems((previous) =>
        previous.map((student) =>
          student.id === studentId
            ? {
                ...student,
                verification_status,
                status: approve ? "active" : "pending_verification",
              }
            : student
        )
      );
      setSelectedIds((previous) => {
        const next = new Set(previous);
        next.delete(studentId);
        return next;
      });
      if (approve) {
        triggerSuccessFeedback({
          title: "Verification Successful!",
          description: "The student has been successfully verified.",
        });
      } else {
        triggerDeclineFeedback({
          title: "Verification Declined",
          description: "The student verification request was rejected.",
        });
      }
      router.refresh();
    } catch {
      triggerFailureFeedback({
        title: "Verification Failed!",
        description: "Unable to contact the server. Check your connection and try again.",
        durationMs: 5000,
      });
    } finally {
      processingRef.current = false;
      setBusyId(null);
    }
  };

  const handleBulkDecision = async () => {
    if (processingRef.current || !pendingDecision || selectedCount === 0) return;
    processingRef.current = true;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/admin/verification/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: pendingDecision,
          mode: "selected",
          studentIds: [...selectedIds],
          ...(pendingDecision === "reject" && rejectionReason.trim()
            ? { rejectionReason: rejectionReason.trim() }
            : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as BulkResult;
      if (!res.ok) {
        setPendingDecision(null);
        setRejectionReason("");
        triggerFailureFeedback({
          title: "Verification Failed!",
          description: getVerificationErrorMessage(res.status, body.error),
          durationMs: 5000,
        });
        return;
      }

      const updatedIds = body.updatedIds ?? [];
      const updatedCount = body.updated ?? updatedIds.length;
      const failedCount = Math.max(
        body.failed ?? body.failures?.length ?? 0,
        selectedCount - updatedCount - (body.skipped ?? 0)
      );
      const skippedCount = body.skipped ?? 0;
      const verification_status = pendingDecision === "approve" ? "verified" : "rejected";
      const partialMessage = `${updatedCount} succeeded, ${failedCount} failed, ${skippedCount} skipped.${
        body.failures?.[0]?.reason ? ` ${body.failures[0].reason}.` : ""
      }`;

      if (updatedIds.length > 0) {
        const updatedIdSet = new Set(updatedIds);
        setItems((previous) =>
          previous.map((student) =>
            updatedIdSet.has(student.id)
              ? {
                  ...student,
                  verification_status,
                  status: pendingDecision === "approve" ? "active" : "pending_verification",
                }
              : student
          )
        );
      }
      setSelectedIds(new Set());

      if (failedCount > 0 || skippedCount > 0 || updatedCount < selectedCount) {
        triggerFailureFeedback({
          title: "Verification Failed!",
          description: partialMessage,
          durationMs: 5000,
        });
      } else if (pendingDecision === "approve" && updatedCount > 0) {
        triggerSuccessFeedback({
          title: "Verification Successful!",
          description: `${updatedCount} student${updatedCount === 1 ? "" : "s"} successfully verified.`,
        });
      } else if (updatedCount > 0) {
        const reason = rejectionReason.trim();
        triggerDeclineFeedback({
          title: "Verification Declined",
          description: `${updatedCount} student verification request${updatedCount === 1 ? "" : "s"} rejected.${reason ? ` Reason: ${reason}` : ""}`,
        });
      } else {
        triggerFailureFeedback({
          title: "Verification Failed!",
          description: "No selected requests could be processed.",
          durationMs: 5000,
        });
      }

      setPendingDecision(null);
      setRejectionReason("");
      router.refresh();
    } catch {
      setPendingDecision(null);
      setRejectionReason("");
      triggerFailureFeedback({
        title: "Verification Failed!",
        description: "Unable to contact the server. Check your connection and try again.",
        durationMs: 5000,
      });
    } finally {
      processingRef.current = false;
      setBulkBusy(false);
    }
  };

  const togglePageSelection = () => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (allPageSelected) {
        selectablePageItems.forEach((student) => next.delete(student.id));
      } else {
        selectablePageItems.forEach((student) => next.add(student.id));
      }
      return next;
    });
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-card/60 p-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="verification-status-filter" className="text-xs font-medium">
              Verification status
            </label>
            <select
              id="verification-status-filter"
              className="h-9 w-full rounded-md border border-input/90 bg-background/85 px-3 text-sm"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="verified">Verified</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="verification-registration-search" className="text-xs font-medium">
              Registration number
            </label>
            <Input
              id="verification-registration-search"
              value={registrationSearch}
              placeholder="Search registration"
              onChange={(event) => {
                setRegistrationSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="verification-name-search" className="text-xs font-medium">
              Student name
            </label>
            <Input
              id="verification-name-search"
              value={nameSearch}
              placeholder="Search name"
              onChange={(event) => {
                setNameSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <span className="mr-1 text-sm text-muted-foreground" aria-live="polite">
            {selectedCount} selected
          </span>
          <Button
            type="button"
            size="sm"
            disabled={selectedCount === 0 || bulkBusy || busyId !== null}
            onClick={() => setPendingDecision("approve")}
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            Verify All
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={selectedCount === 0 || bulkBusy || busyId !== null}
            onClick={() => setPendingDecision("reject")}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Reject All
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border/70">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input
                  type="checkbox"
                  aria-label="Select all pending requests on this page"
                  checked={allPageSelected}
                  disabled={selectablePageItems.length === 0 || bulkBusy || busyId !== null}
                  onChange={togglePageSelection}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
              </TableHead>
              {renderSortHeader("registration_number", "Reg No")}
              {renderSortHeader("full_name", "Student Name")}
              <TableHead>Email</TableHead>
              {renderSortHeader("district", "District")}
              {renderSortHeader("created_at", "Submitted")}
              {renderSortHeader("verification_status", "Status")}
              <TableHead className="text-right">Decision</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {items.length === 0
                    ? "No student verification requests are available."
                    : "No requests match the current filters."}
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((student) => (
                <TableRow key={student.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={`Select ${student.full_name} (${student.registration_number})`}
                      checked={selectedIds.has(student.id)}
                      disabled={!isActionable(student) || bulkBusy || busyId !== null}
                      onChange={() =>
                        setSelectedIds((previous) => {
                          const next = new Set(previous);
                          if (next.has(student.id)) next.delete(student.id);
                          else next.add(student.id);
                          return next;
                        })
                      }
                      className="h-4 w-4 rounded border-input accent-primary"
                    />
                  </TableCell>
                  <TableCell className="font-mono text-xs">{student.registration_number}</TableCell>
                  <TableCell className="font-medium">{student.full_name}</TableCell>
                  <TableCell>{student.email ?? "—"}</TableCell>
                  <TableCell>{student.district ?? "—"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {new Date(student.created_at).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        student.verification_status === "verified"
                          ? "success"
                          : student.verification_status === "rejected"
                            ? "destructive"
                            : "warning"
                      }
                    >
                      {displayStatus(student.verification_status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    {isActionable(student) ? (
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId !== null || bulkBusy}
                          onClick={() => handleDecision(student.id, false)}
                        >
                          {busyId === student.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Reject
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyId !== null || bulkBusy}
                          onClick={() => handleDecision(student.id, true)}
                        >
                          {busyId === student.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          Verify
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Processed</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>
          Showing {filteredSortedItems.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
          {Math.min(currentPage * PAGE_SIZE, filteredSortedItems.length)} of{" "}
          {filteredSortedItems.length} requests
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </Button>
          <span aria-live="polite">
            Page {currentPage} of {totalPages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </Button>
        </div>
      </div>

      <Dialog
        open={pendingDecision !== null}
        onOpenChange={(open) => {
          if (!open && !bulkBusy) {
            setPendingDecision(null);
            setRejectionReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pendingDecision === "approve" ? "Verify selected students?" : "Reject selected students?"}
            </DialogTitle>
            <DialogDescription>
              {pendingDecision === "approve"
                ? `This will verify and activate ${selectedCount} selected pending request${selectedCount === 1 ? "" : "s"}.`
                : `This will reject ${selectedCount} selected pending request${selectedCount === 1 ? "" : "s"}.`}
              {" "}Only requests that are still pending or unverified will be changed.
            </DialogDescription>
          </DialogHeader>
          {pendingDecision === "reject" && (
            <div className="space-y-1.5">
              <label htmlFor="bulk-rejection-reason" className="text-sm font-medium">
                Rejection reason <span className="text-muted-foreground">(optional)</span>
              </label>
              <Textarea
                id="bulk-rejection-reason"
                value={rejectionReason}
                maxLength={500}
                disabled={bulkBusy}
                onChange={(event) => setRejectionReason(event.target.value)}
                placeholder="Add a reason to include in the verification record"
              />
              <p className="text-right text-xs text-muted-foreground">
                {rejectionReason.length}/500
              </p>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={bulkBusy}
              onClick={() => {
                setPendingDecision(null);
                setRejectionReason("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={pendingDecision === "reject" ? "destructive" : "default"}
              disabled={bulkBusy || selectedCount === 0}
              onClick={handleBulkDecision}
            >
              {bulkBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {bulkBusy
                ? "Processing…"
                : pendingDecision === "approve"
                  ? `Verify ${selectedCount}`
                  : `Reject ${selectedCount}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
