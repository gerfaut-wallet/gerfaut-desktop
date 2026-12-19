import { RefreshCw } from "lucide-react";
import { errorMessage } from "../lib/ipc";
import { Button } from "./Button";
import { sentence } from "../lib/sentence";

/** A page whose data could not be read: what failed, in the core's
    words, and a way to ask again. The bare line it replaces gave no
    reason and no way out but switching pages, and a failed list of
    UTXOs read as a wallet holding none. */
export function LoadFailure({
  what,
  error,
  onRetry,
  retrying = false,
  className = "",
}: {
  /** The sentence's subject: "This wallet", "The UTXOs". */
  what: string;
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  /** The fade of the page that shows it, when it follows a loading state. */
  className?: string;
}) {
  return (
    <div role="alert" className={`py-4 ${className}`}>
      <p className="font-ui text-sm text-text">{what} could not be loaded.</p>
      {error !== null && error !== undefined && (
        <p className="mt-1 max-w-xl break-words font-ui text-xs text-muted">
          {sentence(errorMessage(error))}
        </p>
      )}
      <Button variant="primary" className="mt-3" icon={RefreshCw} busy={retrying} onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
