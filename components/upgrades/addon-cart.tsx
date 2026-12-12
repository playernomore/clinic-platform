"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Minus, Plus, ShoppingCart, Trash2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { MAX_STACK, type CartLine } from "@/lib/upgrades/cart-rules";
import type { UpgradeCode } from "@/lib/plans";
import { cn } from "@/lib/utils";

/**
 * 032: add-to-cart on Settings → Add-ons. The owner collects several add-ons, pays once by
 * GCash, Maya or bank, and sends one proof. The server prices the cart again from the
 * live price list; the amounts here are for display.
 */

export type CartItemInfo = {
  code: UpgradeCode;
  name: string;
  unitPhp: number;
  stackable: boolean;
  /** "first month", "prepaid" */
  priceNote: string;
};

type CartState = {
  lines: CartLine[];
  has: (code: UpgradeCode) => boolean;
  add: (code: UpgradeCode) => void;
  setQuantity: (code: UpgradeCode, quantity: number) => void;
  remove: (code: UpgradeCode) => void;
  clear: () => void;
  enabled: boolean;
  /** Opens the checkout dialog. */
  checkout: () => void;
};

const CartContext = createContext<CartState | null>(null);

const peso = (n: number) => `₱${n.toLocaleString("en-PH", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

const METHODS = [
  { id: "gcash", label: "GCash" },
  { id: "paymaya", label: "Maya" },
  { id: "bank_transfer", label: "Bank transfer" },
  { id: "other", label: "Other" },
] as const;

const MAX_BYTES = 5 * 1024 * 1024;

export function AddonCartProvider({
  clinicId,
  items,
  enabled,
  children,
}: {
  clinicId: string;
  items: CartItemInfo[];
  /** Owner, no order waiting, not the demo. */
  enabled: boolean;
  children: React.ReactNode;
}) {
  const key = `velty-care-cart:${clinicId}`;
  const known = useMemo(() => new Map(items.map((item) => [item.code, item])), [items]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const loaded = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  // The cart survives a reload or a visit to another page, on this browser only.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as CartLine[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser's storage after mount
      setLines(saved.filter((line) => known.has(line.code) && Number.isInteger(line.quantity) && line.quantity >= 1));
    } catch {
      setLines([]);
    }
    loaded.current = true;
  }, [key, known]);
  useEffect(() => {
    if (loaded.current) localStorage.setItem(key, JSON.stringify(lines));
  }, [key, lines]);

  const value: CartState = {
    lines,
    enabled,
    has: (code) => lines.some((line) => line.code === code),
    add: (code) =>
      setLines((prev) => (prev.some((line) => line.code === code) ? prev : [...prev, { code, quantity: 1 }])),
    setQuantity: (code, quantity) =>
      setLines((prev) =>
        prev.map((line) =>
          line.code === code ? { ...line, quantity: Math.min(known.get(code)?.stackable ? MAX_STACK : 1, Math.max(1, quantity)) } : line,
        ),
      ),
    remove: (code) => setLines((prev) => prev.filter((line) => line.code !== code)),
    clear: () => setLines([]),
    checkout: () => dialog.current?.showModal(),
  };

  return (
    <CartContext.Provider value={value}>
      {children}
      <CartBar items={known} dialog={dialog} />
    </CartContext.Provider>
  );
}

/** Always-visible cart at the top of Add-ons: what is in it, the total, and Checkout. */
export function CartSummary({ items }: { items: CartItemInfo[] }) {
  const cart = useCart();
  if (!cart.enabled) return null;
  const known = new Map(items.map((item) => [item.code, item]));
  const lines = cart.lines.filter((line) => known.has(line.code));
  const total = lines.reduce((sum, line) => sum + (known.get(line.code)?.unitPhp ?? 0) * line.quantity, 0);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-4">
      <div className="flex min-w-0 items-start gap-3 text-sm">
        <ShoppingCart className="mt-0.5 size-5 shrink-0" aria-hidden />
        {lines.length ? (
          <div className="min-w-0">
            <p className="font-medium">
              Your cart: {lines.length} item{lines.length === 1 ? "" : "s"} · <span className="tabular-nums">{peso(total)}</span>
            </p>
            <p className="text-muted-foreground">
              {lines.map((line) => `${known.get(line.code)!.name}${line.quantity > 1 ? ` × ${line.quantity}` : ""}`).join(", ")}
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground">Your cart is empty. Tap Add to cart on anything below.</p>
        )}
      </div>
      <Button type="button" disabled={!lines.length} onClick={cart.checkout}>
        Checkout
      </Button>
    </div>
  );
}

function useCart(): CartState {
  const cart = useContext(CartContext);
  if (!cart) throw new Error("AddToCartButton needs AddonCartProvider");
  return cart;
}

export function AddToCartButton({ code, label = "Add to cart", variant = "default" }: { code: UpgradeCode; label?: string; variant?: "default" | "outline" }) {
  const cart = useCart();
  if (!cart.enabled) return null;
  if (cart.has(code)) {
    return (
      <Button type="button" variant="outline" onClick={() => cart.remove(code)}>
        <CheckCircle2 aria-hidden className="text-emerald-600" /> In your cart (remove)
      </Button>
    );
  }
  return (
    <Button type="button" variant={variant} onClick={() => cart.add(code)}>
      <ShoppingCart aria-hidden /> {label}
    </Button>
  );
}

function CartBar({
  items,
  dialog,
}: {
  items: Map<UpgradeCode, CartItemInfo>;
  dialog: React.RefObject<HTMLDialogElement | null>;
}) {
  const cart = useCart();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const lines = cart.lines.filter((line) => items.has(line.code));
  const total = lines.reduce((sum, line) => sum + (items.get(line.code)?.unitPhp ?? 0) * line.quantity, 0);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (file instanceof File && file.size > MAX_BYTES) {
      setResult({ ok: false, message: "The image is too large. The limit is 5 MB." });
      return;
    }
    form.set("cart", JSON.stringify(lines));
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/addons/order", { method: "POST", body: form });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      const ok = response.ok && !!body?.ok;
      setResult({ ok, message: body?.message ?? (ok ? "Sent." : "Something went wrong. Please try again.") });
      if (ok) {
        cart.clear();
        router.refresh();
      }
    } catch {
      setResult({ ok: false, message: "No connection. Please try again." });
    } finally {
      setPending(false);
    }
  }

  if (!cart.enabled) return null;

  return (
    <>
      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <p className="flex items-center gap-2 text-sm">
              <ShoppingCart className="size-4" aria-hidden />
              <span>
                <strong>{lines.length}</strong> add-on{lines.length === 1 ? "" : "s"} in your cart ·{" "}
                <strong className="tabular-nums">{peso(total)}</strong>
              </span>
            </p>
            <Button
              type="button"
              onClick={() => {
                setResult(null);
                dialog.current?.showModal();
              }}
            >
              <ShoppingCart aria-hidden /> Checkout
            </Button>
          </div>
        </div>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="cart-title"
        className="m-auto w-[min(40rem,calc(100vw-2rem))] rounded-xl border bg-background p-0 text-foreground shadow-xl backdrop:bg-black/40"
        onClick={(event) => {
          if (event.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="space-y-5 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="cart-title" className="text-lg font-semibold">
              Checkout
            </h2>
            <Button type="button" size="sm" variant="ghost" aria-label="Close" onClick={() => dialog.current?.close()}>
              <X aria-hidden />
            </Button>
          </div>

          {result?.ok && !lines.length ? (
            <p role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> {result.message}
            </p>
          ) : (
            <>
              <table className="w-full text-sm">
                <caption className="sr-only">Add-ons in your cart</caption>
                <tbody>
                  {lines.map((line) => {
                    const item = items.get(line.code)!;
                    return (
                      <tr key={line.code} className="border-b">
                        <td className="py-2 pr-2">
                          <p className="font-medium">{item.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {peso(item.unitPhp)} {item.priceNote}
                          </p>
                        </td>
                        <td className="py-2 pr-2">
                          {item.stackable && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`One less ${item.name}`}
                                disabled={line.quantity <= 1}
                                onClick={() => cart.setQuantity(line.code, line.quantity - 1)}
                              >
                                <Minus aria-hidden />
                              </Button>
                              <span className="w-6 text-center tabular-nums">{line.quantity}</span>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={`One more ${item.name}`}
                                disabled={line.quantity >= MAX_STACK}
                                onClick={() => cart.setQuantity(line.code, line.quantity + 1)}
                              >
                                <Plus aria-hidden />
                              </Button>
                            </div>
                          )}
                        </td>
                        <td className="py-2 pr-2 text-right font-medium tabular-nums">{peso(item.unitPhp * line.quantity)}</td>
                        <td className="py-2 text-right">
                          <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${item.name}`} onClick={() => cart.remove(line.code)}>
                            <Trash2 aria-hidden />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td className="pt-3 font-semibold" colSpan={2}>
                      Total to pay now
                    </td>
                    <td className="pt-3 text-right text-base font-bold tabular-nums">{peso(total)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
              <p className="text-sm text-muted-foreground">
                Pay this total in one GCash, Maya or bank transfer (need our details? Email{" "}
                <a className="font-medium underline" href="mailto:billing@veltysolutions.com">
                  billing@veltysolutions.com
                </a>
                ), then send the proof below. We switch every add-on on once the payment is checked. Monthly add-ons are
                then added to your regular subscription bill.
              </p>

              <form onSubmit={submit} className="space-y-4">
                <fieldset className="grid min-w-0 gap-4 sm:grid-cols-2" disabled={pending || !lines.length}>
                  <div className="space-y-1.5">
                    <Label htmlFor="cart-method">Paid by</Label>
                    <NativeSelect id="cart-method" name="method" defaultValue="gcash">
                      {METHODS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cart-reference">Reference number</Label>
                    <Input id="cart-reference" name="reference" required minLength={4} maxLength={80} placeholder="e.g. 1012 345 678901" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cart-date">Date paid</Label>
                    <Input id="cart-date" name="paidOn" type="date" required max={today} defaultValue={today} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cart-file">Screenshot of the payment (PNG or JPG, up to 5 MB)</Label>
                    <Input id="cart-file" name="file" type="file" accept="image/png,image/jpeg" required />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="cart-note">Note for VELTY (optional)</Label>
                    <Input id="cart-note" name="note" maxLength={300} />
                  </div>
                </fieldset>
                {result && !result.ok && (
                  <p role="alert" className="text-sm text-red-700">
                    {result.message}
                  </p>
                )}
                <Button type="submit" size="lg" className={cn("w-full")} disabled={pending || !lines.length}>
                  {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Upload aria-hidden />}
                  Send proof for {peso(total)}
                </Button>
              </form>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
