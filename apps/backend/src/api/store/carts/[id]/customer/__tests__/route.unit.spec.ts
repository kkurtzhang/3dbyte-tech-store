import { Modules } from "@medusajs/framework/utils";

import { POST } from "../route";

const mockRun = jest.fn();
jest.mock("../../../../../../workflows/handoff-shopping-cart", () => ({
  handoffShoppingCartWorkflow: () => ({ run: mockRun }),
}));

function createResponse() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
}

describe("POST /store/carts/:id/customer", () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    { actor: undefined, cart: "cart_123", email: undefined, status: 401 },
    { actor: "cus_123", cart: "", email: undefined, status: 400 },
    { actor: "cus_123", cart: "cart_123", email: null, status: 400 },
  ])("preserves the handoff preconditions ($status)", async ({ actor, cart, email, status }) => {
    const res = createResponse();
    await POST({
      auth_context: { actor_id: actor },
      params: { id: cart },
      scope: { resolve: () => ({ retrieveCustomer: async () => ({ id: actor, email }) }) },
    } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(mockRun).not.toHaveBeenCalled();
  });

  it("attaches the authenticated customer to the current cart", async () => {
    const customerModule = {
      retrieveCustomer: jest.fn().mockResolvedValue({
        id: "cus_123",
        email: "ava@example.com", has_account: true,
      }),
    };
    const cartModule = {
      retrieveCart: jest.fn().mockResolvedValue({ id: "cart_123" }),
    };
    const req = {
      auth_context: { actor_id: "cus_123" },
      params: { id: "cart_123" }, headers: {}, publishable_key_context: { sales_channel_ids: ["channel"] },
      scope: {
        resolve: jest.fn((key: string) => {
          if (key === Modules.CUSTOMER) return customerModule;
          if (key === Modules.CART) return cartModule;
          throw new Error(`Unexpected module ${key}`);
        }),
      },
    };
    const res = createResponse();

    await POST(req as never, res as never);

    expect(mockRun).toHaveBeenCalledWith({
      input: expect.objectContaining({ id: "cart_123", actor: "cus_123", channels: ["channel"] }),
    });
    expect(cartModule.retrieveCart).toHaveBeenCalledWith("cart_123");
    expect(res.json).toHaveBeenCalledWith({
      cart: { id: "cart_123" },
    });
  });
});
