package com.jhatpat.commerce.order;

import java.util.Set;

public enum OrderStatus {
    PENDING_PAYMENT, PLACED, PACKING, READY, OUT_FOR_DELIVERY, DELIVERED, CANCELLED;

    static final Set<OrderStatus> CUSTOMER_CAN_CANCEL = Set.of(PENDING_PAYMENT, PLACED);
    /** Once a rider has the bag, the stock is no longer in the store to put back. */
    static final Set<OrderStatus> ADMIN_CAN_CANCEL = Set.of(PENDING_PAYMENT, PLACED, PACKING, READY);
}
