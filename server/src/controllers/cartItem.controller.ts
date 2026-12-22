import { Request, Response, NextFunction } from "express";
import { cartItemService } from "../services";
import { ApiError } from "../utils";

class CartItemController {
  // =====================================================
  // ADD ITEM TO CART
  // =====================================================
 async addItem(req: Request, res: Response, next: NextFunction) {
  try {
    const { cart_id, product_id, quantity } = req.body;

    // =====================================================
    // SERVICE HANDLES BUSINESS LOGIC + ERRORS
    // =====================================================
    const item = await cartItemService.addItem(
      { cart_id, product_id, quantity },
      (req as any).user?.id,
      (req as any).session_id
    );

    return res.status(201).json({
      success: true,
      message: "Item added to cart successfully",
      data: item,
    });
  } catch (error) {
    next(error); 
  }
}

  // =====================================================
  // GET ALL ITEMS IN CART
  // =====================================================
  async getCartItems(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).user?.id;
      const items = await cartItemService.getCartItems(userId);

      return res.status(200).json({
        success: true,
        message: "Cart items retrieved successfully",
        data: items,
      });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }

  // =====================================================
  // GET CART ITEM BY ID
  // =====================================================
  async getCartItemById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const userId = (req as any).user?.id;

      if (!id || Number.isNaN(id)) {
        return next(new ApiError(400, "Valid cart item id is required"));
      }

      const item = await cartItemService.getCartItemById(id, userId);

      if (!item) {
        return next(new ApiError(404, "Cart item not found"));
      }

      return res.status(200).json({
        success: true,
        message: "Cart item retrieved successfully",
        data: item,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // UPDATE ITEM QUANTITY
  // =====================================================
  async updateQuantity(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const userId = (req as any).user?.id;
      const { quantity } = req.body;

      if (!quantity) {
        return next(new ApiError(400, "quantity is required"));
      }

      const item = await cartItemService.updateQuantity(
        id,
        { quantity },
        userId,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Cart item quantity updated successfully",
        data: item,
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // REMOVE ITEM (cart_id + product_id)
  // =====================================================
  async removeItem(req: Request, res: Response, next: NextFunction) {
    try {
      const { product_id } = req.body;
      const userId = (req as any).user?.id;

      if (!product_id || Number.isNaN(Number(product_id))) {
        return next(new ApiError(400, "Valid product_id is required"));
      }

      await cartItemService.removeItem(
        { product_id: Number(product_id) },
        userId,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Item removed from cart successfully",
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // DELETE ITEM BY ID
  // =====================================================
  async deleteItem(req: Request, res: Response, next: NextFunction) {
    try {
      const id = Number(req.params.id);
      const userId = (req as any).user?.id;

      if (!id || Number.isNaN(id)) {
        return next(new ApiError(400, "Valid cart item id is required"));
      }

      await cartItemService.deleteItem(
        { id },
        userId,
        (req as any).session_id
      );

      return res.status(200).json({
        success: true,
        message: "Cart item deleted successfully",
      });
    } catch (error: any) {
      return next(new ApiError(404, error.message));
    }
  }

  // =====================================================
  // CLEAR CART
  // =====================================================
  async clearCart(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).user?.id;
      await cartItemService.clearCart(userId);

      return res.status(200).json({
        success: true,
        message: "Cart cleared successfully",
      });
    } catch (error: any) {
      return next(new ApiError(500, error.message));
    }
  }
}

export const cartItemController = new CartItemController();