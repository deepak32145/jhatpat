package com.jhatpat.commerce.order;

import java.util.Set;

public enum OrderStatus {
    PENDING_PAYMENT, PLACED, PACKING, READY, OUT_FOR_DELIVERY, DELIVERED, CANCELLED;

    static final Set<OrderStatus> CUSTOMER_CAN_CANCEL = Set.of(PENDING_PAYMENT, PLACED);
    /** Once a rider has the bag, the stock is no longer in the store to put back. */
    static final Set<OrderStatus> ADMIN_CAN_CANCEL = Set.of(PENDING_PAYMENT, PLACED, PACKING, READY);
    /** Still in the store. A rider may take the order now, and be on the way there while it is packed. */
    static final Set<OrderStatus> IN_STORE = Set.of(PLACED, PACKING, READY);
    /** A rider who holds an order in one of these is busy. The unique index in MongoSetup uses the same ones. */
    public static final Set<OrderStatus> WITH_RIDER = Set.of(PLACED, PACKING, READY, OUT_FOR_DELIVERY);
}
