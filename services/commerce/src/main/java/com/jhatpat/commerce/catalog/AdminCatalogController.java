package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.common.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce/admin")
class AdminCatalogController {
    private final MongoTemplate mongo;
    private final CatalogService catalog;
    private final InventoryService inventory;

    AdminCatalogController(MongoTemplate mongo, CatalogService catalog, InventoryService inventory) {
        this.mongo = mongo;
        this.catalog = catalog;
        this.inventory = inventory;
    }

    record ProductInput(
            @NotBlank @Size(max = 120) String name,
            @NotNull @Size(max = 60) String brand,
            @NotBlank String categoryId,
            @NotBlank @Size(max = 30) String unit,
            @NotNull @Size(max = 1000) String description,
            @NotNull @Size(max = 8) String emoji,
            @Pattern(regexp = "https://.+") @Size(max = 500) String imageUrl,
            @NotNull Boolean active) {}

    record StockInput(
            @NotNull @Min(1) @Max(100_000_00) Long price,
            @NotNull @Min(1) @Max(100_000_00) Long mrp,
            @NotNull @Min(-100_000) @Max(100_000) Integer stockDelta) {}

    /** Creates or updates a product. The id is a slug chosen by the caller. */
    @PutMapping("/products/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void save(@PathVariable String id, @Valid @RequestBody ProductInput in) {
        if (!id.matches("[a-z0-9]+(-[a-z0-9]+)*") || id.length() > 80) {
            throw ApiException.badRequest("BAD_ID", "The product id may contain lower-case letters, digits and hyphens.");
        }
        Category category = mongo.findById(in.categoryId(), Category.class);
        if (category == null) throw ApiException.badRequest("BAD_CATEGORY", "Choose an existing category.");
        var update = new Update()
                .set("name", in.name()).set("brand", in.brand()).set("categoryId", in.categoryId())
                .set("unit", in.unit()).set("description", in.description()).set("emoji", in.emoji())
                .set("imageUrl", in.imageUrl()).set("active", in.active())
                .set("searchTokens", Product.tokens(in.name(), in.brand(), category.name()))
                .setOnInsert("popularity", 0);
        mongo.upsert(Query.query(Criteria.where("_id").is(id)), update, Product.class);
    }

    @GetMapping("/stores/{storeId}/inventory")
    List<CatalogService.Item> list(@PathVariable String storeId, @RequestParam(required = false) String q) {
        return catalog.inventory(catalog.store(storeId).id(), q);
    }

    @PatchMapping("/stores/{storeId}/inventory/{productId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void adjust(@PathVariable String storeId, @PathVariable String productId, @Valid @RequestBody StockInput in) {
        inventory.adjust(catalog.store(storeId).id(), productId, in.price(), in.mrp(), in.stockDelta());
    }
}
