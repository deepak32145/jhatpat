package com.jhatpat.commerce;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.jhatpat.commerce.catalog.Inventory;
import com.jhatpat.commerce.order.Order;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.lifecycle.Startables;
import org.testcontainers.mongodb.MongoDBContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Runs the whole application against real MongoDB and Redis; only the access token is simulated. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
abstract class IntegrationTest {
    static final String API = "/api/commerce";
    static final String STORE = "ggn-sector-45";
    static final String MILK = "doodhwala-toned-milk";
    static final String RICE = "grainery-basmati-rice";

    @ServiceConnection
    static final MongoDBContainer MONGO = new MongoDBContainer("mongo:8").withReplicaSet();

    @ServiceConnection(name = "redis")
    static final GenericContainer<?> REDIS = new GenericContainer<>("redis:8-alpine").withExposedPorts(6379);

    static {
        Startables.deepStart(MONGO, REDIS).join();
    }

    @Autowired MockMvc mvc;
    @Autowired MongoTemplate mongo;
    @Autowired JsonMapper json;

    @BeforeEach
    void reset() {
        for (String c : List.of("orders", "outbox", "couponUses")) mongo.getCollection(c).deleteMany(new org.bson.Document());
        stock(MILK, 50);
        stock(RICE, 50);
    }

    record Reply(int status, JsonNode body) {
        String code() {
            return body.path("code").asString("");
        }
    }

    record User(String id, String role) {}

    static User customer() {
        return new User("cust-" + UUID.randomUUID(), "CUSTOMER");
    }

    static User rider() {
        return new User("rider-" + UUID.randomUUID(), "RIDER");
    }

    static final User ADMIN = new User("admin", "ADMIN");

    Reply send(User user, MockHttpServletRequestBuilder request, Object body) {
        try {
            if (user != null) {
                request.with(jwt()
                        .jwt(j -> j.subject(user.id()).claim("role", user.role()).claim("name", "Asha").claim("phone", "+919876543210"))
                        .authorities(new SimpleGrantedAuthority("ROLE_" + user.role())));
            }
            if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body));
            MockHttpServletResponse res = mvc.perform(request).andReturn().getResponse();
            String text = res.getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
            return new Reply(res.getStatus(), json.readTree(text.isEmpty() ? "{}" : text));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    Reply read(User user, String path) {
        return send(user, get(API + path), null);
    }

    Reply write(User user, String path, Object body) {
        return send(user, post(API + path), body);
    }

    static Map<String, Object> cart(String productId, int quantity, String coupon) {
        var cart = new java.util.HashMap<String, Object>();
        cart.put("storeId", STORE);
        cart.put("items", List.of(Map.of("productId", productId, "quantity", quantity)));
        cart.put("couponCode", coupon);
        return cart;
    }

    Reply place(User user, String key, Map<String, Object> cart, String method, long total) {
        var address = Map.of("label", "Home", "line1", "B-12", "line2", "Sector 45", "landmark", "", "lat", 28.45, "lng", 77.07);
        return send(user, post(API + "/orders").header("Idempotency-Key", key),
                Map.of("cart", cart, "address", address, "paymentMethod", method, "expectedTotal", total));
    }

    /** One pack of milk: 28 + 25 delivery + 4 handling. */
    Reply placeMilk(User user, String method) {
        return place(user, UUID.randomUUID().toString(), cart(MILK, 1, null), method, 5700);
    }

    void stock(String productId, int quantity) {
        mongo.updateFirst(byId(Inventory.key(STORE, productId)), Update.update("available", quantity), Inventory.class);
    }

    int stock(String productId) {
        return mongo.findById(Inventory.key(STORE, productId), Inventory.class).available();
    }

    Order order(Reply reply) {
        return mongo.findById(reply.body().path("id").asString(), Order.class);
    }

    static Query byId(String id) {
        return Query.query(Criteria.where("_id").is(id));
    }

    /** Starts all calls at the same moment. */
    static <T> List<T> together(int times, java.util.function.IntFunction<Callable<T>> call) {
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(times)) {
            var futures = IntStream.range(0, times).mapToObj(i -> pool.submit(() -> {
                start.await();
                return call.apply(i).call();
            })).toList();
            start.countDown();
            return futures.stream().map(f -> {
                try {
                    return f.get();
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }).toList();
        }
    }
}
