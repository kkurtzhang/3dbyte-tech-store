import { Metadata } from "next";
import { getFilamentBulkOffer } from "@/lib/medusa/filament-bulk";
import { CartTemplate } from "@/features/cart/components/cart-template";

export const metadata: Metadata = {
  title: "Shopping Cart",
  description: "View and manage items in your cart.",
};

export const dynamic = "force-dynamic";

export default async function CartPage() {
  const filamentOffer = await getFilamentBulkOffer();
  return (
    <div className="container py-8 md:py-12">
      <CartTemplate filamentOffer={filamentOffer} />
    </div>
  );
}
