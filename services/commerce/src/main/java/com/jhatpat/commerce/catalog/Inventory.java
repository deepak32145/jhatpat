package com.jhatpat.commerce.catalog;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** Price and sellable stock of one product in one store. */
@Document("inventory")
public record Inventory(@Id String id, String storeId, String productId, long price, long mrp, int available) {

    public static String key(String storeId, String productId) {
        return storeId + ":" + productId;
    }
}
