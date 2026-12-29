package com.jhatpat.commerce;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.jhatpat.commerce.common.Period;
import com.jhatpat.commerce.order.Order;
import com.jhatpat.commerce.order.Order.PaymentStatus;
import com.jhatpat.commerce.order.OrderStatus;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Range;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.context.ApplicationContext;

class OrderTest extends IntegrationTest {
    private static final Map<String, String> PROOF = Map.of("paymentId", "pay_1", "signature", "mock");

    @Autowired StringRedisTemplate redis;
    @Autowired ApplicationContext context;

    void runJob(String name) {
        ReflectionTestUtils.invokeMethod(context.getBean("orderJobs"), name);
    }

    String path(Reply order) {
        return "/orders/" + order.body().path("id").asString();
    }

    void setStatus(Reply order, String status, int expected) {
        assertThat(write(ADMIN, "/admin" + path(order) + "/status", Map.of("status", status)).status()).isEqualTo(expected);
    }

    Reply readyOrder(User customer) {
        var order = placeMilk(customer, "COD");
        setStatus(order, "PACKING", 200);
        setStatus(order, "READY", 200);
        return order;
    }

    Reply rider(User rider, Reply order, String action) {
        return write(rider, "/rider" + path(order) + "/" + action, null);
    }

    void collect(User rider, Reply order) {
        assertThat(rider(rider, order, "claim").status()).isEqualTo(200);
        assertThat(rider(rider, order, "pickup").status()).isEqualTo(200);
    }

    @Test
    void cashOrderGoesFromCartToDoor() throws Exception {
        redis.delete("order-events");
        var customer = customer();
        var rider = rider();
        var order = placeMilk(customer, "COD");
        assertThat(order.status()).isEqualTo(201);
        assertThat(stock(MILK)).isEqualTo(49);
        String code = order.body().path("deliveryCode").asString();

        var offer = read(rider, "/rider/board").body().at("/offers/0");
        assertThat(offer.path("status").asString()).isEqualTo("PLACED");
        assertThat(offer.path("pay").asLong()).isEqualTo(2700);
        assertThat(offer.toString()).doesNotContain("Asha", "+91", "B-12", "deliveryCode");

        var claimed = write(rider, "/rider" + path(order) + "/claim", null);
        assertThat(claimed.body().path("deliveryCode").isNull()).isTrue();
        assertThat(claimed.body().at("/address/line1").asString()).isEqualTo("B-12");

        // The rider goes to the store while it packs, and cannot leave without the order.
        setStatus(order, "PACKING", 200);
        assertThat(rider(rider, order, "at-store").status()).isEqualTo(200);
        assertThat(rider(rider, order, "at-store").status()).isEqualTo(200);
        assertThat(rider(rider, order, "pickup").code()).isEqualTo("NOT_PACKED");
        assertThat(write(rider, "/rider" + path(order) + "/deliver", Map.of("code", code)).status()).isEqualTo(404);
        setStatus(order, "READY", 200);
        assertThat(rider(rider(), order, "pickup").status()).isEqualTo(404);
        assertThat(rider(rider, order, "pickup").body().path("status").asString()).isEqualTo("OUT_FOR_DELIVERY");
        var seen = read(customer, path(order)).body();
        assertThat(seen.at("/pickup/acceptedAt").isNull()).isFalse();
        assertThat(seen.at("/pickup/arrivedAt").isNull()).isFalse();

        String wrong = code.equals("0000") ? "1111" : "0000";
        assertThat(write(rider, "/rider" + path(order) + "/deliver", Map.of("code", wrong)).code()).isEqualTo("WRONG_CODE");
        assertThat(write(rider(), "/rider" + path(order) + "/deliver", Map.of("code", code)).status()).isEqualTo(404);
        assertThat(write(rider, "/rider" + path(order) + "/deliver", Map.of("code", code)).status()).isEqualTo(200);

        var done = order(order);
        assertThat(done.status()).isEqualTo(OrderStatus.DELIVERED);
        assertThat(done.payment().status()).isEqualTo(PaymentStatus.PAID);
        setStatus(order, "CANCELLED", 409);

        // Every change reaches the stream that the realtime service reads.
        for (int i = 0; i < 50 && redis.opsForStream().size("order-events") < 7; i++) Thread.sleep(100);
        var events = redis.opsForStream().range("order-events", Range.unbounded());
        assertThat(events).hasSize(7);
        assertThat(events.getLast().getValue().get("data").toString())
                .contains("\"status\":\"DELIVERED\"", "\"version\":7", rider.id(), customer.id());
    }

    @Test
    void neverSellsMoreThanItHas() {
        stock(MILK, 5);
        var replies = together(20, i -> () -> placeMilk(customer(), "COD"));
        assertThat(replies).filteredOn(r -> r.status() == 201).hasSize(5);
        assertThat(replies).filteredOn(r -> r.status() != 201).allMatch(r -> r.code().equals("OUT_OF_STOCK"));
        assertThat(stock(MILK)).isZero();
        assertThat(mongo.count(new Query(), Order.class)).isEqualTo(5);
    }

    @Test
    void repeatedCheckoutCreatesOneOrder() {
        var customer = customer();
        var replies = together(8, i -> () -> place(customer, "same-key-123", cart(RICE, 2, "WELCOME50"), "COD", 23800));
        assertThat(replies).allMatch(r -> r.status() == 201);
        assertThat(replies.stream().map(this::path).distinct()).hasSize(1);
        assertThat(stock(RICE)).isEqualTo(48);
        assertThat(place(customer, "same-key-123", cart(MILK, 1, null), "COD", 5700).code()).isEqualTo("KEY_REUSED");
    }

    @Test
    void couponWorksOncePerCustomerAndReturnsOnCancel() {
        var customer = customer();
        var replies = together(4, i -> () -> place(customer, "coupon-key-" + i, cart(RICE, 2, "WELCOME50"), "COD", 23800));
        assertThat(replies).filteredOn(r -> r.status() == 201).hasSize(1);
        assertThat(replies).filteredOn(r -> r.status() != 201).allMatch(r -> r.code().equals("COUPON_USED"));
        assertThat(stock(RICE)).isEqualTo(48);

        var placed = replies.stream().filter(r -> r.status() == 201).findFirst().orElseThrow();
        assertThat(write(customer, path(placed) + "/cancel", null).status()).isEqualTo(200);
        assertThat(stock(RICE)).isEqualTo(50);
        assertThat(place(customer, "coupon-key-x", cart(RICE, 2, "WELCOME50"), "COD", 23800).status()).isEqualTo(201);
    }

    @Test
    void refusesAStalePriceOrAFarAddress() {
        assertThat(place(customer(), "stale-price", cart(MILK, 1, null), "COD", 100).code()).isEqualTo("PRICE_CHANGED");
        var far = cart(MILK, 1, null);
        far.put("storeId", "del-saket");
        assertThat(place(customer(), "far-address", far, "COD", 5700).code()).isEqualTo("NOT_SERVICEABLE");
    }

    @Test
    void onlineOrderIsPlacedOncePaidAndRefundedOnCancel() {
        var customer = customer();
        var order = placeMilk(customer, "ONLINE");
        assertThat(order.body().path("status").asString()).isEqualTo("PENDING_PAYMENT");
        assertThat(order.body().at("/checkout/provider").asString()).isEqualTo("mock");
        assertThat(write(customer, path(order) + "/payment", Map.of("paymentId", "x", "signature", "forged")).status()).isEqualTo(400);
        assertThat(write(customer(), path(order) + "/payment", PROOF).status()).isEqualTo(404);

        together(4, i -> () -> write(customer, path(order) + "/payment", PROOF)).forEach(r -> assertThat(r.status()).isEqualTo(204));
        var paid = order(order);
        assertThat(paid.status()).isEqualTo(OrderStatus.PLACED);
        assertThat(paid.version()).isEqualTo(2);

        write(customer, path(order) + "/cancel", null);
        assertThat(order(order).payment().status()).isEqualTo(PaymentStatus.REFUND_PENDING);
        runJob("refund");
        assertThat(order(order).payment().status()).isEqualTo(PaymentStatus.REFUNDED);
    }

    @Test
    void unpaidOrderExpiresAndALatePaymentIsRefunded() {
        var customer = customer();
        var order = placeMilk(customer, "ONLINE");
        runJob("expireUnpaid");
        assertThat(order(order).status()).isEqualTo(OrderStatus.PENDING_PAYMENT);

        mongo.updateFirst(byId(order(order).id()),
                Update.update("paymentDueAt", Instant.now().minus(Duration.ofSeconds(1))), Order.class);
        runJob("expireUnpaid");
        assertThat(order(order).status()).isEqualTo(OrderStatus.CANCELLED);
        assertThat(stock(MILK)).isEqualTo(50);

        write(customer, path(order) + "/payment", PROOF);
        assertThat(order(order).status()).isEqualTo(OrderStatus.CANCELLED);
        assertThat(order(order).payment().status()).isEqualTo(PaymentStatus.REFUND_PENDING);
    }

    @Test
    void aRiderHoldsOneOrderAndAnOrderHasOneRider() {
        var first = readyOrder(customer());
        var claims = together(5, i -> () -> write(rider(), "/rider" + path(first) + "/claim", null));
        assertThat(claims).filteredOn(r -> r.status() == 200).hasSize(1);
        assertThat(claims).filteredOn(r -> r.status() != 200).allMatch(r -> r.code().equals("TAKEN"));

        var orders = List.of(readyOrder(customer()), readyOrder(customer()));
        var rider = rider();
        var both = together(2, i -> () -> write(rider, "/rider" + path(orders.get(i)) + "/claim", null));
        assertThat(both.stream().map(Reply::status)).containsExactlyInAnyOrder(200, 409);
    }

    @Test
    void aRiderCanGiveAnOrderBackBeforeThePickup() {
        var rider = rider();
        var order = placeMilk(customer(), "COD");
        rider(rider, order, "claim");
        assertThat(rider(rider, order, "claim").status()).isEqualTo(200);
        assertThat(read(rider(), "/rider/board").body().path("offers")).isEmpty();
        startFrom(rider, order, Map.of("lat", 28.4595, "lng", 77.0266));
        assertThat(rider(rider(), order, "release").status()).isEqualTo(404);
        assertThat(rider(rider, order, "release").status()).isEqualTo(204);
        assertThat(order(order).tripStart()).isNull();
        assertThat(order(order).pickup()).isNull();
        assertThat(read(rider, "/rider/board").body().path("offers").size()).isEqualTo(1);

        var other = rider();
        setStatus(order, "PACKING", 200);
        setStatus(order, "READY", 200);
        collect(other, order);
        assertThat(rider(other, order, "release").status()).isEqualTo(404);
    }

    @Test
    void aCancelledOrderFreesItsRider() {
        var customer = customer();
        var rider = rider();
        var order = placeMilk(customer, "COD");
        rider(rider, order, "claim");
        assertThat(write(customer, path(order) + "/cancel", null).status()).isEqualTo(200);
        var board = read(rider, "/rider/board").body();
        assertThat(board.path("active").isNull()).isTrue();
        assertThat(board.path("cancelled").asString()).isEqualTo(order.body().path("number").asString());
        assertThat(read(rider(), "/rider/board").body().path("cancelled").isNull()).isTrue();
        assertThat(rider(rider, order, "pickup").status()).isEqualTo(404);
        assertThat(rider(rider, placeMilk(customer(), "COD"), "claim").status()).isEqualTo(200);
    }

    @Test
    void riderAndCustomerShareOneRouteAndNobodyElseSeesIt() {
        var customer = customer();
        var rider = rider();
        var order = readyOrder(customer);
        write(rider, "/rider" + path(order) + "/claim", null);
        var routes = together(4, i -> () -> read(i % 2 == 0 ? customer : rider, path(order) + "/route"));
        assertThat(routes).allMatch(r -> r.status() == 200);
        assertThat(routes.stream().map(Reply::body).distinct()).hasSize(1);
        assertThat(routes.getFirst().body().at("/points/2/lat").asDouble()).isEqualTo(28.45);
        assertThat(read(customer(), path(order) + "/route").status()).isEqualTo(404);
        assertThat(read(rider, "/rider/board").body().path("demoRide").asBoolean()).isTrue();
    }

    @Test
    void aTripCanStartWhereTheRiderIs() {
        var customer = customer();
        var rider = rider();
        var order = readyOrder(customer);
        var gurugram = Map.of("lat", 28.4595, "lng", 77.0266);
        assertThat(startFrom(rider, order, gurugram).status()).isEqualTo(404);
        write(rider, "/rider" + path(order) + "/claim", null);
        String toStore = path(order) + "/route?leg=PICKUP";
        assertThat(read(customer, toStore).code()).isEqualTo("NOT_STARTED");

        long before = order(order).version();
        assertThat(startFrom(rider(), order, gurugram).status()).isEqualTo(404);
        assertThat(startFrom(rider, order, Map.of("lat", 128, "lng", 77)).status()).isEqualTo(400);
        assertThat(startFrom(rider, order, gurugram).body().at("/tripStart/lng").asDouble()).isEqualTo(77.0266);
        // The customer's browser hears of it and then reads the new route.
        assertThat(order(order).version()).isEqualTo(before + 1);
        assertThat(read(customer, path(order)).body().at("/tripStart/lat").asDouble()).isEqualTo(28.4595);
        var route = read(customer, toStore).body();
        assertThat(route.at("/points/0/lat").asDouble()).isEqualTo(28.4595);
        assertThat(route.at("/points/2/lat").asDouble()).isEqualTo(28.4430);
        assertThat(read(customer, path(order) + "/route").body().at("/points/0/lat").asDouble()).isEqualTo(28.4430);

        rider(rider, order, "at-store");
        assertThat(startFrom(rider, order, gurugram).code()).isEqualTo("AT_STORE");
        rider(rider, order, "pickup");
        write(rider, "/rider" + path(order) + "/deliver", Map.of("code", order.body().path("deliveryCode").asString()));
        // North 1.8 km and east 3.9 km to the store, then 1.1 km to the door.
        assertThat(order(order).riderPay().meters()).isBetween(6800L, 6900L);
    }

    private Reply startFrom(User rider, Reply order, Map<String, ?> place) {
        return send(rider, put(API + "/rider" + path(order) + "/trip-start"), place);
    }

    @Test
    void ridersEarnByDistanceAndSeeOnlyTheirOwnDeliveries() {
        var rider = rider();
        assertThat(read(rider, "/rider/earnings").body().at("/ever/amount").asLong()).isZero();
        for (int i = 0; i < 2; i++) {
            var customer = customer();
            var order = readyOrder(customer);
            collect(rider, order);
            // The second trip is never opened on a map, so its distance is an estimate.
            if (i == 0) read(customer, path(order) + "/route");
            write(rider, "/rider" + path(order) + "/deliver", Map.of("code", order.body().path("deliveryCode").asString()));
        }
        var today = LocalDate.now(Period.INDIA);
        var deliveries = read(rider, "/rider/deliveries?from=" + today).body();
        assertThat(deliveries.path("deliveries").size()).isEqualTo(2);
        assertThat(deliveries.toString()).doesNotContain("Asha", "+91", "B-12");
        // North 778 m, east 322 m: 20 + 6 x 1.1 = 26.60. Estimated: 842 m x 1.3, the same after rounding.
        assertThat(deliveries.at("/deliveries/1/meters").asInt()).isBetween(1090, 1110);
        assertThat(deliveries.at("/deliveries/1/amount").asLong()).isEqualTo(2700);
        assertThat(deliveries.at("/deliveries/0/amount").asLong()).isEqualTo(2700);

        var earnings = read(rider, "/rider/earnings?from=%s&to=%s".formatted(today.minusDays(6), today)).body();
        assertThat(earnings.at("/today/deliveries").asInt()).isEqualTo(2);
        assertThat(earnings.at("/ever/amount").asLong()).isEqualTo(5400);
        assertThat(earnings.at("/period/amount").asLong()).isEqualTo(5400);
        assertThat(earnings.at("/days/0/date").asString()).isEqualTo(today.toString());

        String before = "?to=" + today.minusDays(1);
        assertThat(read(rider, "/rider/deliveries" + before).body().path("deliveries")).isEmpty();
        assertThat(read(rider, "/rider/earnings" + before).body().at("/period/amount").asLong()).isZero();
        assertThat(read(rider, "/rider/earnings?from=2026-02-01&to=2026-01-01").code()).isEqualTo("BAD_PERIOD");
        assertThat(read(rider, "/rider/earnings?from=soon").status()).isEqualTo(400);
        assertThat(read(rider(), "/rider/deliveries").body().path("deliveries")).isEmpty();
        assertThat(read(customer(), "/rider/earnings").status()).isEqualTo(403);
    }

    @Test
    void customersSearchTheirOrders() {
        var customer = customer();
        placeMilk(customer, "COD");
        var rice = place(customer, "rice-order", cart(RICE, 2, null), "COD", 28800);
        placeMilk(customer(), "COD");
        assertThat(found(customer, "")).isEqualTo(2);
        assertThat(found(customer, "?q=toned MILK")).isEqualTo(1);
        assertThat(found(customer, "?q=milk rice")).isZero();
        assertThat(found(customer, "?q=.*")).isZero();
        assertThat(found(customer, "?q=" + rice.body().path("number").asString().toLowerCase())).isEqualTo(1);
        var today = LocalDate.now(Period.INDIA);
        assertThat(found(customer, "?q=rice&from=%s&to=%s".formatted(today, today))).isEqualTo(1);
        assertThat(found(customer, "?to=" + today.minusDays(1))).isZero();
    }

    private int found(User customer, String query) {
        return read(customer, "/orders" + query).body().size();
    }

    @Test
    void earlierDeliveriesGetTheirPay() {
        var rider = rider();
        var order = readyOrder(customer());
        collect(rider, order);
        setStatus(order, "DELIVERED", 200);
        mongo.updateFirst(byId(order(order).id()), new Update().unset("riderPay"), Order.class);
        assertThat(read(rider, "/rider/deliveries").body().path("deliveries")).isEmpty();
        runJob("payForEarlierDeliveries");
        assertThat(read(rider, "/rider/earnings").body().at("/ever/amount").asLong()).isEqualTo(2700);
    }

    @Test
    void deliveryCodeLocksAfterFiveGuessesAndTheStoreCanFinish() {
        var order = readyOrder(customer());
        var rider = rider();
        collect(rider, order);
        String code = order.body().path("deliveryCode").asString();
        String wrong = code.equals("0000") ? "1111" : "0000";
        for (int i = 0; i < 5; i++) write(rider, "/rider" + path(order) + "/deliver", Map.of("code", wrong));
        assertThat(write(rider, "/rider" + path(order) + "/deliver", Map.of("code", code)).code()).isEqualTo("CODE_LOCKED");
        setStatus(order, "DELIVERED", 200);
    }

    @Test
    void keepsPeopleOutOfWhatIsNotTheirs() {
        var order = placeMilk(customer(), "COD");
        assertThat(read(customer(), path(order)).status()).isEqualTo(404);
        assertThat(write(customer(), path(order) + "/cancel", null).status()).isEqualTo(404);
        assertThat(read(null, "/orders").status()).isEqualTo(401);
        assertThat(read(customer(), "/admin/orders?status=PLACED").status()).isEqualTo(403);
        assertThat(read(customer(), "/rider/board").status()).isEqualTo(403);
        assertThat(read(ADMIN, "/admin/orders?status=PLACED&storeId=" + STORE).body().size()).isEqualTo(1);
        assertThat(read(ADMIN, "/admin/orders?status=PLACED&storeId=del-saket").body().size()).isZero();
        assertThat(read(ADMIN, "/admin/summary").body().at("/today/PLACED").asInt()).isEqualTo(1);
    }
}
