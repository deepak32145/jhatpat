package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.order.Order.PaymentStatus;
import com.jhatpat.commerce.payment.PaymentGateway;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Background work. Every step claims its order atomically, so any number of replicas may run it. */
@Component
class OrderJobs {
    private static final Logger log = LoggerFactory.getLogger(OrderJobs.class);
    private static final Duration REFUND_RETRY = Duration.ofMinutes(2);

    private final MongoTemplate mongo;
    private final OrderService orders;
    private final PaymentGateway gateway;

    OrderJobs(MongoTemplate mongo, OrderService orders, PaymentGateway gateway) {
        this.mongo = mongo;
        this.orders = orders;
        this.gateway = gateway;
    }

    /** For orders that were delivered before riders' pay was recorded. */
    @EventListener(ApplicationReadyEvent.class)
    void payForEarlierDeliveries() {
        var unpaid = Query.query(Criteria.where("status").is(OrderStatus.DELIVERED).and("riderPay").is(null));
        try (var found = mongo.stream(unpaid, Order.class)) {
            found.forEach(order -> mongo.updateFirst(
                    Query.query(Criteria.where("_id").is(order.id()).and("riderPay").is(null)),
                    Update.update("riderPay", orders.payFor(order, order.history().getLast().at())), Order.class));
        }
    }

    /** Gives stock back when the customer never paid. */
    @Scheduled(fixedDelayString = "${app.jobs-interval:15s}")
    void expireUnpaid() {
        var due = Query.query(Criteria.where("status").is(OrderStatus.PENDING_PAYMENT)
                .and("paymentDueAt").lt(Instant.now())).limit(100);
        for (Order order : mongo.find(due, Order.class)) {
            try {
                orders.cancel(order.id(), "Payment was not completed in time.", Set.of(OrderStatus.PENDING_PAYMENT));
            } catch (ApiException e) {
                log.info("Order {} was not expired: {}", order.number(), e.code());
            }
        }
    }

    @Scheduled(fixedDelayString = "${app.jobs-interval:15s}")
    void refund() {
        Order order;
        while ((order = claimRefund()) != null) {
            try {
                gateway.refund(order.payment().paymentId(), order.bill().total());
                mongo.updateFirst(Query.query(Criteria.where("_id").is(order.id())),
                        Update.update("payment.status", PaymentStatus.REFUNDED), Order.class);
                log.info("Refunded order {}", order.number());
            } catch (RuntimeException e) {
                log.error("Refund failed for order {}, will retry", order.number(), e);
            }
        }
    }

    private Order claimRefund() {
        Instant now = Instant.now();
        return mongo.findAndModify(
                Query.query(Criteria.where("payment.status").is(PaymentStatus.REFUND_PENDING)
                        .orOperator(Criteria.where("payment.refundRetryAt").is(null),
                                Criteria.where("payment.refundRetryAt").lt(now))),
                Update.update("payment.refundRetryAt", now.plus(REFUND_RETRY)), Order.class);
    }
}
