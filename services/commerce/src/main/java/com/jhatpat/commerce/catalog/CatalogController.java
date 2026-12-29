package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.common.ApiException;
import java.time.Duration;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce")
class CatalogController {
    private final CatalogService catalog;
    private final PlaceService places;

    CatalogController(CatalogService catalog, PlaceService places) {
        this.catalog = catalog;
        this.places = places;
    }

    /** Without a radius, the store delivers anywhere. */
    record StoreView(String id, String name, String area, String city, double lat, double lng, Integer radiusMeters) {
        static StoreView of(Store s, boolean anywhere) {
            return new StoreView(s.id(), s.name(), s.area(), s.city(), s.location().getY(), s.location().getX(),
                    anywhere ? null : s.radiusMeters());
        }
    }

    record NearestView(StoreView store, int etaMinutes) {}

    @GetMapping("/stores")
    ResponseEntity<List<StoreView>> stores() {
        return cached(Duration.ofMinutes(5), catalog.stores().stream().map(this::view).toList());
    }

    @GetMapping("/stores/nearest")
    NearestView nearest(@RequestParam double lat, @RequestParam double lng) {
        check(lat, lng);
        var found = catalog.nearest(lat, lng);
        return new NearestView(view(found.store()), found.etaMinutes());
    }

    record NearView(StoreView store, long meters, int etaMinutes, boolean serves, long itemsInStock) {}

    @GetMapping("/stores/near")
    List<NearView> near(@RequestParam double lat, @RequestParam double lng) {
        check(lat, lng);
        return catalog.storesNear(lat, lng).stream()
                .map(n -> new NearView(view(n.store()), Math.round(n.meters()), n.etaMinutes(), n.serves(), n.itemsInStock()))
                .toList();
    }

    private static void check(double lat, double lng) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
            throw ApiException.badRequest("BAD_LOCATION", "That location is not valid.");
        }
    }

    private StoreView view(Store store) {
        return StoreView.of(store, catalog.deliversAnywhere());
    }

    @GetMapping("/places")
    List<PlaceService.Place> places(@RequestParam String q) {
        if (q.strip().length() < 3 || q.length() > 100) {
            throw ApiException.badRequest("BAD_SEARCH", "Type at least 3 letters of the place.");
        }
        return places.search(q);
    }

    @GetMapping("/categories")
    ResponseEntity<List<Category>> categories() {
        return cached(Duration.ofMinutes(5), catalog.categories());
    }

    @GetMapping("/stores/{storeId}/home")
    ResponseEntity<List<CatalogService.Section>> home(@PathVariable String storeId) {
        return cached(Duration.ofSeconds(15), catalog.home(storeId));
    }

    @GetMapping("/stores/{storeId}/products")
    ResponseEntity<CatalogService.Page> products(
            @PathVariable String storeId,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "24") int size) {
        if (page < 0 || page > 1000 || size < 1 || size > 60 || (q != null && q.length() > 80)) {
            throw ApiException.badRequest("BAD_REQUEST", "Invalid request.");
        }
        return cached(Duration.ofSeconds(15), catalog.products(storeId, category, q, page, size));
    }

    @GetMapping("/stores/{storeId}/products/{productId}")
    CatalogService.Item product(@PathVariable String storeId, @PathVariable String productId) {
        return catalog.product(storeId, productId);
    }

    private static <T> ResponseEntity<T> cached(Duration age, T body) {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(age).cachePublic()).body(body);
    }
}
