import Link from "next/link";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="font-mono text-sm text-primary">404</p>
        <h1 className="mt-2 font-display text-4xl font-semibold">Page not found</h1>
        <Link href="/" className="mt-6 inline-block rounded-lg border border-border px-4 py-2 text-sm hover:bg-secondary">
          Back to Meridian
        </Link>
      </div>
    </main>
  );
}
