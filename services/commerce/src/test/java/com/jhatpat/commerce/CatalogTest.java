package com.jhatpat.commerce;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.Map;
import org.junit.jupiter.api.Test;

class CatalogTest extends IntegrationTest {
    @Test
    void findsTheNearestStoreThatServesALocation() {
        var near = read(null, "/stores/nearest?lat=28.45&lng=77.07");
        assertThat(near.body().at("/store/id").asString()).isEqualTo(STORE);
        assertThat(near.body().path("etaMinutes").asInt()).isBetween(5, 20);
        assertThat(read(null, "/stores/nearest?lat=19.07&lng=72.87").code()).isEqualTo("NOT_SERVICEABLE");
        assertThat(read(null, "/stores/nearest?lat=NaN&lng=0").status()).isEqualTo(400);
    }

    @Test
    void listsEveryStoreWithItsOwnStockClosestFirst() {
        var stores = read(null, "/stores/near?lat=28.45&lng=77.07").body();
        assertThat(stores.size()).isEqualTo(10);
        assertThat(stores.at("/0/store/id").asString()).isEqualTo(STORE);
        assertThat(stores.at("/0/serves").asBoolean()).isTrue();
        assertThat(stores.valueStream().map(s -> s.path("meters").asInt())).isSorted();
        var saket = stores.valueStream().filter(s -> s.at("/store/id").asString().equals("del-saket")).findFirst().orElseThrow();
        assertThat(saket.path("serves").asBoolean()).isFalse();

        stock(MILK, 0);
        var after = read(null, "/stores/near?lat=28.45&lng=77.07").body();
        assertThat(after.at("/0/itemsInStock").asInt()).isEqualTo(stores.at("/0/itemsInStock").asInt() - 1);
        assertThat(after.at("/1/itemsInStock")).isEqualTo(stores.at("/1/itemsInStock"));
        assertThat(read(null, "/stores/near?lat=NaN&lng=0").status()).isEqualTo(400);
    }

    @Test
    void placeSearchFailsPolitely() {
        assertThat(read(null, "/places?q=ab").status()).isEqualTo(400);
        assertThat(read(null, "/places?q=patel nagar").code()).isEqualTo("SEARCH_UNAVAILABLE");
    }

    @Test
    void searchesByWordBeginningsAndAliases() {
        for (String q : new String[] {"mil", "MILK toned", "doodh"}) {
            var items = read(null, "/stores/" + STORE + "/products?q=" + q).body().path("items");
            assertThat(items.valueStream().map(i -> i.path("id").asString())).as(q).contains(MILK);
        }
        assertThat(read(null, "/stores/" + STORE + "/products?q=.*").status()).isEqualTo(200);
        assertThat(read(null, "/stores/" + STORE + "/products?q=zzz").body().path("items")).isEmpty();
    }

    @Test
    void pagesThroughACategoryWithoutRepeats() {
        String path = "/stores/" + STORE + "/products?category=vegetables&size=4&page=";
        var first = read(null, path + 0).body();
        var second = read(null, path + 1).body();
        assertThat(first.path("hasMore").asBoolean()).isTrue();
        assertThat(second.path("hasMore").asBoolean()).isFalse();
        assertThat(first.path("items").size() + second.path("items").size()).isEqualTo(7);
        assertThat(first.path("items").values()).doesNotContainAnyElementsOf(second.path("items").values());
    }

    @Test
    void hidesExactStockFromThePublic() {
        assertThat(read(null, "/stores/" + STORE + "/products/" + MILK).body().path("available").asInt()).isEqualTo(10);
        assertThat(read(null, "/stores/" + STORE + "/home").body().size()).isEqualTo(8);
    }

    @Test
    void quotesFeesCouponsAndShortages() {
        var small = write(null, "/quotes", cart(MILK, 2, null)).body();
        assertThat(small.at("/bill/total").asLong()).isEqualTo(5600 + 2500 + 400);

        var free = write(null, "/quotes", cart(RICE, 2, "welcome50")).body();
        assertThat(free.at("/bill/deliveryFee").asLong()).isZero();
        assertThat(free.at("/bill/discount").asLong()).isEqualTo(5000);

        assertThat(write(null, "/quotes", cart(MILK, 1, "WELCOME50")).body().path("couponMessage").asString())
                .contains("₹171");

        stock(MILK, 1);
        var short_ = write(null, "/quotes", cart(MILK, 3, null)).body();
        assertThat(short_.at("/shortages/0/available").asInt()).isEqualTo(1);
        assertThat(short_.at("/lines/0/quantity").asInt()).isEqualTo(1);
        assertThat(write(null, "/quotes", cart(MILK, 11, null)).status()).isEqualTo(400);
    }

    @Test
    void adminManagesProductsAndStock() {
        var product = new java.util.HashMap<String, Object>(Map.of("name", "Paneer", "brand", "Doodhwala",
                "categoryId", "dairy", "unit", "200 g", "description", "", "emoji", "🧀", "active", true));
        assertThat(send(customer(), put(API + "/admin/products/test-paneer"), product).status()).isEqualTo(403);
        assertThat(send(ADMIN, put(API + "/admin/products/test-paneer"), product).status()).isEqualTo(204);

        String stock = API + "/admin/stores/" + STORE + "/inventory/test-paneer";
        assertThat(send(ADMIN, patch(stock), Map.of("price", 9000, "mrp", 8000, "stockDelta", 5)).code())
                .isEqualTo("PRICE_ABOVE_MRP");
        assertThat(send(ADMIN, patch(stock), Map.of("price", 9000, "mrp", 9500, "stockDelta", 5)).status()).isEqualTo(204);
        assertThat(send(ADMIN, patch(stock), Map.of("price", 9000, "mrp", 9500, "stockDelta", -9)).code())
                .isEqualTo("STOCK_CHANGED");
        assertThat(stock("test-paneer")).isEqualTo(5);

        product.put("active", false);
        send(ADMIN, put(API + "/admin/products/test-paneer"), product);
        assertThat(read(null, "/stores/" + STORE + "/products/test-paneer").status()).isEqualTo(404);
        // Still listed for the admin, who may want to bring it back.
        assertThat(read(ADMIN, "/admin/stores/" + STORE + "/inventory?q=paneer").body().at("/0/active").asBoolean(true)).isFalse();
    }
}
