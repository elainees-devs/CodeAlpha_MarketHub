import { prisma, ApiError } from "../utils";
import { ICartItem } from "../types/interfaces.types";
import { mapCartItem, CartItemEntity } from "../mappers";
import {
  CreateCartItemInput,
  UpdateCartItemInput,
  RemoveCartItemInput,
  DeleteCartItemInput,
} from "../schemas";
import { auditLogService } from "./auditLog.service";

class CartItemService {
  private async getOrCreateUserCartId(userId: number): Promise<number> {
    const existing = await prisma.carts.findFirst({
      where: { user_id: userId },
      select: { id: true },
    });
    if (existing) return existing.id;

    try {
      const created = await prisma.carts.create({
        data: { user_id: userId },
        select: { id: true },
      });
      return created.id;
    } catch (error: any) {
      if (error?.code !== "P2002") throw error;
      const concurrent = await prisma.carts.findFirst({
        where: { user_id: userId },
        select: { id: true },
      });
      if (!concurrent) throw error;
      return concurrent.id;
    }
  }

  private async getUserCartId(userId: number): Promise<number | null> {
    const existing = await prisma.carts.findFirst({
      where: { user_id: userId },
      select: { id: true },
    });
    return existing?.id ?? null;
  }

  private async getOwnedCartItem(itemId: number, userId: number) {
    const item = await prisma.cart_items.findUnique({
      where: { id: itemId },
      include: { carts: { select: { user_id: true } } },
    });

    if (!item) throw new ApiError(404, "Cart item not found");
    if (item.carts?.user_id !== userId) {
      throw new ApiError(403, "Forbidden: cart item does not belong to this user");
    }
    return item;
  }

  // =====================================================
  // ADD ITEM TO CART
  // =====================================================
  async addItem(
  data: CreateCartItemInput,
  changed_by?: number,
  session_id?: string
): Promise<ICartItem> {
  if (!changed_by) {
    throw new ApiError(401, "Unauthorized");
  }

  const { product_id, quantity } = data;
  const cart_id = await this.getOrCreateUserCartId(changed_by);

  // =====================================================
  // GET PRODUCT STOCK
  // =====================================================
  const product = await prisma.products.findUnique({
    where: { id: product_id },
  });

  if (!product) {
    throw new ApiError(404, "Product not found");
  }

  const existingItem = await prisma.cart_items.findFirst({
    where: { cart_id, product_id },
  });

  // =====================================================
  // CALCULATE TOTAL QUANTITY (IMPORTANT FIX)
  // =====================================================
  const currentQty = existingItem?.quantity ?? 0;
  const newTotal = currentQty + quantity;

  // =====================================================
  // STOCK VALIDATION (THIS FIXES YOUR TEST)
  // =====================================================
  if (newTotal > product.stock) {
    throw new ApiError(400, "Stock limit exceeded");
  }

  // ========================
  // UPDATE EXISTING ITEM
  // ========================
  if (existingItem) {
    const updated = await prisma.cart_items.update({
      where: { id: existingItem.id },
      data: {
        quantity: newTotal,
      },
    });

    await auditLogService.createAuditLog({
      table_name: "cart_items",
      record_id: updated.id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: existingItem,
      new_data: updated,
    });

    return mapCartItem(updated as CartItemEntity);
  }

  // ========================
  // CREATE NEW ITEM
  // ========================
  const cartItem = await prisma.cart_items.create({
    data: {
      cart_id,
      product_id,
      quantity,
    },
  });

  await auditLogService.createAuditLog({
    table_name: "cart_items",
    record_id: cartItem.id,
    action: "CREATE",
    changed_by,
    session_id,
    old_data: null,
    new_data: cartItem,
  });

  return mapCartItem(cartItem as CartItemEntity);
}

  // =====================================================
  // GET ALL ITEMS IN CART
  // =====================================================
  async getCartItems(cart_id: number): Promise<ICartItem[]> {
    if (!cart_id) {
      throw new ApiError(401, "Unauthorized");
    }

    const items = await prisma.cart_items.findMany({
      where: {
        carts: {
          user_id: cart_id,
        },
      },
      orderBy: { created_at: "desc" },
    });

    return items.map((item) => mapCartItem(item as CartItemEntity));
  }

  // =====================================================
  // UPDATE ITEM QUANTITY
  // =====================================================
  async updateQuantity(
    item_id: number,
    data: UpdateCartItemInput,
    changed_by?: number,
    session_id?: string
  ): Promise<ICartItem> {
    if (!changed_by) {
      throw new ApiError(401, "Unauthorized");
    }

    const existing = await this.getOwnedCartItem(item_id, changed_by);

    const product = await prisma.products.findUnique({
      where: { id: existing.product_id },
      select: { id: true, name: true, stock: true, deleted_at: true },
    });
    if (!product || product.deleted_at) {
      throw new ApiError(404, "Product not found");
    }
    if (data.quantity > product.stock) {
      throw new ApiError(400, `Stock limit exceeded for ${product.name}`);
    }

    const updated = await prisma.cart_items.update({
      where: { id: item_id },
      data: {
        quantity: data.quantity,
      },
    });

    await auditLogService.createAuditLog({
      table_name: "cart_items",
      record_id: updated.id,
      action: "UPDATE",
      changed_by,
      session_id,
      old_data: existing,
      new_data: updated,
    });

    return mapCartItem(updated as CartItemEntity);
  }

  // =====================================================
  // REMOVE ITEM (cart_id + product_id)
  // =====================================================
  async removeItem(
    data: RemoveCartItemInput,
    changed_by?: number,
    session_id?: string
  ): Promise<void> {
    if (!changed_by) {
      throw new ApiError(401, "Unauthorized");
    }

    const cartId = await this.getUserCartId(changed_by);
    if (!cartId) {
      throw new ApiError(404, "Cart item not found");
    }
    const existing = await prisma.cart_items.findFirst({
      where: {
        cart_id: cartId,
        product_id: data.product_id,
      },
    });

    if (!existing) {
      throw new ApiError(404, "Cart item not found");
    }

    await prisma.cart_items.delete({
      where: { id: existing.id },
    });

    await auditLogService.createAuditLog({
      table_name: "cart_items",
      record_id: existing.id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: existing,
      new_data: null,
    });
  }

  // =====================================================
  // DELETE ITEM BY ID
  // =====================================================
  async deleteItem(
    data: DeleteCartItemInput,
    changed_by?: number,
    session_id?: string
  ): Promise<void> {
    if (!changed_by) {
      throw new ApiError(401, "Unauthorized");
    }

    const existing = await this.getOwnedCartItem(data.id, changed_by);

    await prisma.cart_items.delete({
      where: { id: data.id },
    });

    await auditLogService.createAuditLog({
      table_name: "cart_items",
      record_id: data.id,
      action: "DELETE",
      changed_by,
      session_id,
      old_data: existing,
      new_data: null,
    });
  }

  // =====================================================
  // CLEAR CART
  // =====================================================
  async clearCart(cart_id: number): Promise<void> {
    if (!cart_id) {
      throw new ApiError(401, "Unauthorized");
    }

    const existingItems = await prisma.cart_items.findMany({
      where: {
        carts: {
          user_id: cart_id,
        },
      },
    });

    await prisma.cart_items.deleteMany({
      where: {
        carts: {
          user_id: cart_id,
        },
      },
    });

    // log each deletion (optional but correct for audit)
    for (const item of existingItems) {
      await auditLogService.createAuditLog({
        table_name: "cart_items",
        record_id: item.id,
        action: "DELETE",
        old_data: item,
        new_data: null,
      });
    }
  }

  // =====================================================
  // GET ITEM BY ID
  // =====================================================
  async getCartItemById(item_id: number, changed_by?: number): Promise<ICartItem | null> {
    if (!changed_by) {
      throw new ApiError(401, "Unauthorized");
    }

    const item = await prisma.cart_items.findUnique({
      where: { id: item_id },
      include: { carts: { select: { user_id: true } } },
    });

    if (!item) return null;
    if (item.carts?.user_id !== changed_by) {
      throw new ApiError(403, "Forbidden: cart item does not belong to this user");
    }

    return mapCartItem(item as CartItemEntity);
  }
}

export const cartItemService = new CartItemService();