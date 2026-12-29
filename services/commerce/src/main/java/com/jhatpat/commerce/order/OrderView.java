package com.jhatpat.commerce.order;

import com.jhatpat.commerce.order.Order.PaymentMethod;
import com.jhatpat.commerce.order.Order.PaymentStatus;
import com.jhatpat.commerce.payment.PaymentGateway;
import java.time.Instant;
import java.util.List;

/** What the API shows of an order. Fields that a given reader should not see are null. */
record OrderView(
        String id, String number, OrderStatus status, List<Order.StatusChange> history, List<Order.Line> items,
        Order.Bill bill, String couponCode, Order.Address address, Order.StoreRef store, Order.Customer customer,
        Order.Rider rider, Route.Point tripStart, Order.Pickup pickup, PaymentMethod paymentMethod, PaymentStatus paymentStatus, Checkout checkout,
        String deliveryCode, Instant createdAt, Instant etaAt, boolean cancellable, String cancelReason) {

    /** Everything the browser needs to open the payment screen. */
    record Checkout(String provider, String key, String gatewayOrderId, long amount, Instant dueAt) {}

    static OrderView forCustomer(Order o, PaymentGateway gateway) {
        boolean open = o.status() != OrderStatus.DELIVERED && o.status() != OrderStatus.CANCELLED;
        Checkout checkout = o.status() == OrderStatus.PENDING_PAYMENT && o.payment().gatewayOrderId() != null
                ? new Checkout(gateway.name(), gateway.publicKey(), o.payment().gatewayOrderId(), o.bill().total(), o.paymentDueAt())
                : null;
        return of(o, checkout, open ? o.deliveryCode() : null, OrderStatus.CUSTOMER_CAN_CANCEL.contains(o.status()));
    }

    /** For riders and store staff: never includes the delivery code, which proves the hand-over. */
    static OrderView forStaff(Order o) {
        return of(o, null, null, OrderStatus.ADMIN_CAN_CANCEL.contains(o.status()));
    }

    private static OrderView of(Order o, Checkout checkout, String deliveryCode, boolean cancellable) {
        return new OrderView(o.id(), o.number(), o.status(), o.history(), o.items(), o.bill(), o.couponCode(),
                o.address(), o.store(), o.customer(), o.rider(), o.tripStart(), o.pickup(), o.payment().method(), o.payment().status(), checkout,
                deliveryCode, o.createdAt(), o.createdAt().plusSeconds(o.etaMinutes() * 60L), cancellable, o.cancelReason());
    }
}
