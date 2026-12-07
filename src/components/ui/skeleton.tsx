import { cn } from "@/lib/utils";

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-md border border-border/40 bg-muted/75 motion-reduce:animate-none",
        className
      )}
      {...props}
    />
  );
}
