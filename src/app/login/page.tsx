"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { Button, Card, Field, Input, ErrorBox } from "@/components/ui";

export default function LoginPage() {
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/login", { body: { passcode: pass } });
      location.href = "/";
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <div className="mb-5 flex items-center gap-2 font-semibold">
          <span className="zh flex size-8 items-center justify-center rounded-lg bg-rose text-white">学</span>
          Mandarin Lab
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="접속 암호"><Input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus required /></Field>
          {error && <ErrorBox error={error} />}
          <Button variant="primary" className="w-full" loading={busy} type="submit">들어가기</Button>
        </form>
      </Card>
    </div>
  );
}
