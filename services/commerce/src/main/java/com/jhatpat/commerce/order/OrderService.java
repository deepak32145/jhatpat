package com.jhatpat.commerce.order;

import com.jhatpat.commerce.catalog.CatalogService;
import com.jhatpat.commerce.catalog.InventoryService;
import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.common.Period;
import com.jhatpat.commerce.common.Tx;
import com.jhatpat.commerce.order.Order.Address;
import com.jhatpat.commerce.order.Order.Line;
import com.jhatpat.commerce.order.Order.Payment;
import com.jhatpat.commerce.order.Order.PaymentMethod;
import com.jhatpat.commerce.order.Order.PaymentStatus;
import com.jhatpat.commerce.order.Order.StatusChange;
import com.jhatpat.commerce.order.PricingService.Cart;
import com.jhatpat.commerce.payment.PaymentGateway;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
    private static final Logger log = LoggerFactory.getLogger(OrderService.class);
    private static final SecureRandom RANDOM = new SecureRandom();
    /** No 0/O or 1/I, so a number can be read out over the phone. */
    private static final String NUMBER_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final int MAX_DELIVERY_ATTEMPTS = 5;
    private static final Duration CANCEL_NOTICE = Duration.ofMinutes(10);
    /** Roads are longer than straight lines. */
    private static final double ROAD_FACTOR = 1.3;

    private final MongoTemplate mongo;
    private final Tx tx;
    private final CatalogService catalog;
    private final InventoryService inventory;
    private final PricingService pricing;
    private final PaymentGateway gateway;
    private final AppProperties app;

    OrderService(MongoTemplate mongo, Tx tx, CatalogService catalog, InventoryService inventory,
            PricingService pricing, PaymentGateway gateway, AppProperties app) {
        this.mongo = mongo;
        this.tx = tx;
        this.catalog = catalog;
        this.inventory = inventory;
        this.pricing = pricing;
        this.gateway = gateway;
        this.app = app;
    }

    public record Actor(String id, String name, String phone) {}

    public record NewOrder(Cart cart, Address address, PaymentMethod method, long expectedTotal) {
        /** Built from text, because the hash code of an enum differs from one process to the next. */
        int fingerprint() {
            return toString().hashCode();
        }
    }

    // ---- placing

    /** Repeating a call with the same key returns the first order instead of creating another. */
    public Order place(Actor customer, String idempotencyKey, NewOrder request) {
        Order order;
        try {
            order = tx.run(() -> create(customer, idempotencyKey, request));
        } catch (ApiException | DuplicateKeyException e) {
            // A parallel call with the same key may have won, using up the stock or the coupon on the way.
            order = findByKey(customer.id(), idempotencyKey);
            if (order == null) throw e;
        }
        if (order.requestHash() != request.fingerprint()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "KEY_REUSED",
                    "This checkout was already used for a different order. Please start again.");
        }
        return order.status() == OrderStatus.PENDING_PAYMENT ? withGatewayOrder(order) : order;
    }

    private Order create(Actor customer, String key, NewOrder request) {
        Order existing = findByKey(customer.id(), key);
        if (existing != null) return existing;

        var cart = request.cart();
        var store = catalog.store(cart.storeId());
        var to = request.address();
        if (!catalog.serves(store, to.lat(), to.lng())) {
            throw ApiException.conflict("NOT_SERVICEABLE", "This address is outside the store's delivery area.");
        }

        var quote = pricing.quote(cart);
        if (!quote.shortages().isEmpty()) throw outOfStock();
        if (cart.couponCode() != null && !cart.couponCode().isBlank() && quote.couponCode() == null) {
            throw ApiException.conflict("COUPON_INVALID", quote.couponMessage());
        }
        if (quote.bill().total() != request.expectedTotal()) {
            throw ApiException.conflict("PRICE_CHANGED", "Prices have changed. Please review your cart.");
        }

        // A fixed order of updates keeps two carts with the same items from conflicting more than needed.
        for (Line line : quote.lines().stream().sorted(Comparator.comparing(Line::productId)).toList()) {
            if (!inventory.reserve(store.id(), line.productId(), line.quantity())) throw outOfStock();
        }
        if (quote.couponCode() != null) useCoupon(quote.couponCode(), customer.id());

        Instant now = Instant.now();
        boolean online = request.method() == PaymentMethod.ONLINE;
        OrderStatus status = online ? OrderStatus.PENDING_PAYMENT : OrderStatus.PLACED;
        Order order = mongo.insert(new Order(
                null, newNumber(), new Order.Customer(customer.name(), customer.phone()), customer.id(),
                new Order.StoreRef(store.id(), store.name(), store.location().getY(), store.location().getX()),
                quote.lines(), quote.bill(), quote.couponCode(), to,
                status, List.of(new StatusChange(status, now)),
                new Payment(request.method(), PaymentStatus.PENDING, null, null, null),
                null, null, null, null, null, "%04d".formatted(RANDOM.nextInt(10_000)), 0,
                store.etaMinutes(to.lat(), to.lng()), now, online ? now.plus(app.payment().window()) : null, null,
                key, request.fingerprint(), 1));
        mongo.insert(OutboxEvent.of(order));
        return order;
    }

    /** Calls the gateway after the transaction, because a remote call must not be repeated or held open by it. */
    private Order withGatewayOrder(Order order) {
        if (order.payment().gatewayOrderId() != null) return order;
        String gatewayOrderId;
        try {
            gatewayOrderId = gateway.createOrder(order.number(), order.bill().total());
        } catch (RuntimeException e) {
            // The order stays open until it expires, so the customer can retry with the same key.
            log.error("Could not create a gateway order for {}", order.number(), e);
            throw new ApiException(HttpStatus.BAD_GATEWAY, "PAYMENT_UNAVAILABLE",
                    "We could not reach the payment provider. Please try again.");
        }
        mongo.updateFirst(
                Query.query(Criteria.where("_id").is(order.id()).and("payment.gatewayOrderId").is(null)),
                Update.update("payment.gatewayOrderId", gatewayOrderId), Order.class);
        return get(order.id());
    }

    private void useCoupon(String code, String customerId) {
        if (!mongo.findById(code, Coupon.class).oncePerCustomer()) return;
        try {
            mongo.insert(Coupon.Use.of(code, customerId));
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("COUPON_USED", "You have already used this coupon.");
        }
    }

    // ---- payment

    /** Safe to call more than once: the browser and the webhook both report the same payment. */
    public void paid(String gatewayOrderId, String paymentId) {
        tx.run(() -> {
            Order order = mongo.findOne(Query.query(Criteria.where("payment.gatewayOrderId").is(gatewayOrderId)), Order.class);
            if (order == null) throw ApiException.notFound("Order not found.");
            if (order.status() == OrderStatus.PENDING_PAYMENT) {
                return move(order, OrderStatus.PLACED, new Update()
                        .set("payment.status", PaymentStatus.PAID)
                        .set("payment.paymentId", paymentId));
            }
            if (order.status() == OrderStatus.CANCELLED && order.payment().paymentId() == null) {
                // The money arrived after the order had expired, so it goes back.
                mongo.updateFirst(byId(order.id()), new Update()
                        .set("payment.status", PaymentStatus.REFUND_PENDING)
                        .set("payment.paymentId", paymentId), Order.class);
            }
            return order;
        });
    }

    // ---- moving along

    public Order advance(String orderId, OrderStatus to) {
        return tx.run(() -> {
            Order order = get(orderId);
            boolean allowed = (order.status() == OrderStatus.PLACED && to == OrderStatus.PACKING)
                    || (order.status() == OrderStatus.PACKING && to == OrderStatus.READY);
            if (!allowed) throw alreadyChanged();
            return move(order, to, new Update());
        });
    }

    public Order cancel(String orderId, String reason, Set<OrderStatus> from) {
        return tx.run(() -> {
            Order order = get(orderId);
            if (!from.contains(order.status())) {
                throw ApiException.conflict("CANNOT_CANCEL", "This order can no longer be cancelled.");
            }
            for (Line line : order.items()) inventory.release(order.store().id(), line.productId(), line.quantity());
            if (order.couponCode() != null) {
                mongo.remove(byId(Coupon.Use.of(order.couponCode(), order.customerId()).id()), Coupon.Use.class);
            }
            var update = new Update().set("cancelReason", reason);
            if (order.payment().status() == PaymentStatus.PAID) update.set("payment.status", PaymentStatus.REFUND_PENDING);
            return move(order, OrderStatus.CANCELLED, update);
        });
    }

    // ---- the rider's part, which runs alongside the packing until the pickup

    public Order claim(String orderId, Actor rider) {
        try {
            return tx.run(() -> {
                Order order = get(orderId);
                if (OrderStatus.WITH_RIDER.contains(order.status()) && rider.id().equals(order.riderId())) return order;
                if (!OrderStatus.IN_STORE.contains(order.status()) || order.riderId() != null) {
                    throw ApiException.conflict("TAKEN", "This order is no longer available.");
                }
                return save(order, new Update()
                        .set("riderId", rider.id())
                        .set("rider", new Order.Rider(rider.name(), rider.phone()))
                        .set("pickup.acceptedAt", Instant.now()));
            });
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("ALREADY_DELIVERING", "Finish your current delivery first.");
        }
    }

    /** Offers the order to all riders again. */
    public Order release(String orderId, String riderId) {
        return tx.run(() -> save(beforePickup(orderId, riderId),
                new Update().unset("riderId").unset("rider").unset("tripStart").unset("pickup")));
    }

    /** The rider sets off for the store from here. {@code again} allows a new start until the arrival. */
    public Order startFrom(String orderId, String riderId, Route.Point start, boolean again) {
        return tx.run(() -> {
            Order order = beforePickup(orderId, riderId);
            if (order.tripStart() != null && !again) return order;
            if (order.pickup().arrivedAt() != null) {
                throw ApiException.conflict("AT_STORE", "You are already at the store.");
            }
            return save(order, new Update().set("tripStart", start).set("pickup.startedAt", Instant.now()));
        });
    }

    public Order arriveAtStore(String orderId, String riderId) {
        return tx.run(() -> {
            Order order = beforePickup(orderId, riderId);
            if (order.pickup().arrivedAt() != null) return order;
            return save(order, new Update().set("pickup.arrivedAt", Instant.now()));
        });
    }

    public Order pickUp(String orderId, String riderId) {
        return tx.run(() -> {
            Order order = beforePickup(orderId, riderId);
            if (order.status() != OrderStatus.READY) {
                throw ApiException.conflict("NOT_PACKED", "The store is still packing this order.");
            }
            var update = new Update();
            if (order.pickup().arrivedAt() == null) update.set("pickup.arrivedAt", Instant.now());
            return move(order, OrderStatus.OUT_FOR_DELIVERY, update);
        });
    }

    private Order beforePickup(String orderId, String riderId) {
        Order order = get(orderId);
        if (!riderId.equals(order.riderId()) || !OrderStatus.IN_STORE.contains(order.status())) {
            throw ApiException.notFound("Order not found.");
        }
        return order;
    }

    public Order deliver(String orderId, String riderId, String code) {
        // Counted outside the transaction, so that a wrong guess is not rolled back with it.
        Order order = mongo.findAndModify(
                Query.query(Criteria.where("_id").is(orderId).and("riderId").is(riderId)
                        .and("status").is(OrderStatus.OUT_FOR_DELIVERY)),
                new Update().inc("deliveryAttempts", 1),
                FindAndModifyOptions.options().returnNew(true), Order.class);
        if (order == null) throw ApiException.notFound("Order not found.");
        if (order.deliveryAttempts() > MAX_DELIVERY_ATTEMPTS) {
            throw ApiException.conflict("CODE_LOCKED", "Too many wrong codes. Ask the store to complete this order.");
        }
        if (!order.deliveryCode().equals(code)) {
            throw ApiException.badRequest("WRONG_CODE", 
                    "That is not the code for order %s. Check that the customer has the same order number.".formatted(order.number()));
        }
        return complete(orderId);
    }

    /** Also used by the store when the delivery code cannot be used. */
    public Order complete(String orderId) {
        return tx.run(() -> {
            Order order = get(orderId);
            if (order.status() != OrderStatus.OUT_FOR_DELIVERY) throw alreadyChanged();
            var update = new Update().set("riderPay", payFor(order, Instant.now()));
            if (order.payment().method() == PaymentMethod.COD) update.set("payment.status", PaymentStatus.PAID);
            return move(order, OrderStatus.DELIVERED, update);
        });
    }

    /** For the way to the store and on to the customer. */
    Order.RiderPay payFor(Order order, Instant deliveredAt) {
        double meters = Arrays.stream(Route.Leg.values()).mapToDouble(leg -> metersOf(order, leg)).sum();
        return Order.RiderPay.of(meters, app.pricing(), deliveredAt);
    }

    /** The length of the route that was ridden, or an estimate if nobody ever opened the map. */
    private double metersOf(Order order, Route.Leg leg) {
        if (Route.startOf(order, leg) == null) return 0;
        Route route = mongo.findById(Route.idFor(order, leg), Route.class);
        return route != null ? Route.length(route.points()) : estimate(order, leg);
    }

    private static double estimate(Order order, Route.Leg leg) {
        return Route.startOf(order, leg).metersTo(Route.endOf(order, leg)) * ROAD_FACTOR;
    }

    /** What a rider can expect before accepting. The way to the store comes on top. */
    Order.RiderPay expectedPay(Order order) {
        return Order.RiderPay.of(estimate(order, Route.Leg.DELIVERY), app.pricing(), null);
    }

    /** Must run inside a transaction that has read {@code order}; see {@link Tx}. */
    private Order move(Order order, OrderStatus to, Update update) {
        return save(order, update.set("status", to).push("history", new StatusChange(to, Instant.now())));
    }

    /** Must run inside a transaction, like {@link #move}. */
    private Order save(Order order, Update update) {
        Order saved = mongo.findAndModify(
                byId(order.id()), update.inc("version", 1), FindAndModifyOptions.options().returnNew(true), Order.class);
        mongo.insert(OutboxEvent.of(saved));
        return saved;
    }

    // ---- reading

    public Order get(String id) {
        Order order = mongo.findById(id, Order.class);
        if (order == null) throw ApiException.notFound("Order not found.");
        return order;
    }

    /** Someone else's order looks the same as one that does not exist. */
    public Order getFor(String id, String customerId) {
        Order order = get(id);
        if (!order.customerId().equals(customerId)) throw ApiException.notFound("Order not found.");
        return order;
    }

    /** Newest first. Every word of the search must be in the name of an ordered item, or in the order number. */
    public List<Order> forCustomer(String customerId, String search, Period period, int page, int size) {
        var criteria = period.limit(Criteria.where("customerId").is(customerId), "createdAt");
        if (!search.isBlank()) {
            criteria = criteria.andOperator(Arrays.stream(search.strip().split("\\s+"))
                    .map(word -> Pattern.compile(Pattern.quote(word), Pattern.CASE_INSENSITIVE))
                    .map(word -> new Criteria().orOperator(
                            Criteria.where("items.name").regex(word), Criteria.where("number").regex(word)))
                    .toList());
        }
        return mongo.find(Query.query(criteria)
                .with(Sort.by("createdAt").descending()).skip((long) page * size).limit(size), Order.class);
    }

    /** Every order that waits for a rider, from the moment it is placed. */
    public List<Order> withoutRider() {
        return mongo.find(Query.query(Criteria.where("status").in(OrderStatus.IN_STORE).and("riderId").is(null))
                .with(Sort.by("createdAt")).limit(50), Order.class);
    }

    public Order activeFor(String riderId) {
        return mongo.findOne(Query.query(Criteria.where("riderId").is(riderId)
                .and("status").in(OrderStatus.WITH_RIDER)), Order.class);
    }

    /** The order that was taken from this rider by a cancellation just now, if any. */
    public Order justCancelledFor(String riderId) {
        return mongo.findOne(Query.query(Criteria.where("riderId").is(riderId).and("status").is(OrderStatus.CANCELLED)
                .and("history.at").gt(Instant.now().minus(CANCEL_NOTICE))).with(Sort.by("createdAt").descending()), Order.class);
    }

    private Order findByKey(String customerId, String key) {
        return mongo.findOne(
                Query.query(Criteria.where("customerId").is(customerId).and("idempotencyKey").is(key)), Order.class);
    }

    private static Query byId(String id) {
        return Query.query(Criteria.where("_id").is(id));
    }

    private static String newNumber() {
        var number = new StringBuilder("JP");
        for (int i = 0; i < 8; i++) number.append(NUMBER_ALPHABET.charAt(RANDOM.nextInt(NUMBER_ALPHABET.length())));
        return number.toString();
    }

    private static ApiException outOfStock() {
        return ApiException.conflict("OUT_OF_STOCK", "Some items just sold out. Please review your cart.");
    }

    private static ApiException alreadyChanged() {
        return ApiException.conflict("STATUS_CHANGED", "This order has already moved on. Refresh to see its status.");
    }
}
