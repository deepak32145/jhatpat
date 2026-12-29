package com.jhatpat.commerce;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestPropertySource;

/** Closed afterwards, so that its background jobs do not run next to those of the other tests. */
@TestPropertySource(properties = "app.deliver-anywhere=true")
@DirtiesContext
class DeliverAnywhereTest extends IntegrationTest {
    @Test
    void theNearestStoreTakesAnOrderFromAnywhere() {
        var patelNagar = read(null, "/stores/nearest?lat=28.6519&lng=77.1629").body();
        assertThat(patelNagar.at("/store/id").asString()).isEqualTo("del-patel-nagar");
        assertThat(patelNagar.at("/store/radiusMeters").isNull()).isTrue();

        var all = read(null, "/stores/near?lat=28.6519&lng=77.1629").body();
        assertThat(all.valueStream()).hasSize(10).allMatch(s -> s.path("serves").asBoolean());

        // Any store will do, not only the closest.
        var address = Map.of("label", "Home", "line1", "1", "line2", "West Patel Nagar", "landmark", "", "lat", 28.6519, "lng", 77.1629);
        var order = send(customer(), post(API + "/orders").header("Idempotency-Key", "far-away-1"),
                Map.of("cart", cart(MILK, 1, null), "address", address, "paymentMethod", "COD", "expectedTotal", 5700));
        assertThat(order.status()).isEqualTo(201);
    }
}
