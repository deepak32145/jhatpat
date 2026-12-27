package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.common.ApiException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.stereotype.Service;

@Service
public class InventoryService {
    private final MongoTemplate mongo;

    InventoryService(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** Takes stock only if enough is left. Checking and taking are one database operation. */
    public boolean reserve(String storeId, String productId, int quantity) {
        var query = Query.query(Criteria.where("_id").is(Inventory.key(storeId, productId))
                .and("available").gte(quantity));
        return mongo.updateFirst(query, new Update().inc("available", -quantity), Inventory.class).getModifiedCount() == 1;
    }

    public void release(String storeId, String productId, int quantity) {
        mongo.updateFirst(byKey(storeId, productId), new Update().inc("available", quantity), Inventory.class);
    }

    /**
     * Sets the price and changes stock by a difference rather than to a value, so that units sold while the
     * admin was looking at the page are not brought back.
     */
    public void adjust(String storeId, String productId, long price, long mrp, int stockDelta) {
        if (price > mrp) throw ApiException.badRequest("PRICE_ABOVE_MRP", "The price cannot be higher than the MRP.");
        if (!mongo.exists(Query.query(Criteria.where("_id").is(productId)), Product.class)) {
            throw ApiException.notFound("Product not found.");
        }
        var change = new Update().set("price", price).set("mrp", mrp).inc("available", stockDelta);
        var existing = Query.query(Criteria.where("_id").is(Inventory.key(storeId, productId))
                .and("available").gte(-stockDelta));
        if (mongo.updateFirst(existing, change, Inventory.class).getMatchedCount() == 1) return;
        var changed = ApiException.conflict("STOCK_CHANGED", "Stock has changed. Refresh and try again.");
        if (stockDelta < 0) throw changed;
        try {
            mongo.insert(new Inventory(Inventory.key(storeId, productId), storeId, productId, price, mrp, stockDelta));
        } catch (DuplicateKeyException e) {
            throw changed;
        }
    }

    private static Query byKey(String storeId, String productId) {
        return Query.query(Criteria.where("_id").is(Inventory.key(storeId, productId)));
    }
}
