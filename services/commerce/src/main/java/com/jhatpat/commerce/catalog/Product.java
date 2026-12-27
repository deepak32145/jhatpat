package com.jhatpat.commerce.catalog;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** What a product is. Its price and stock belong to each store: see {@link Inventory}. */
@Document("products")
public record Product(
        @Id String id,
        String name,
        String brand,
        String categoryId,
        String unit,
        String description,
        String emoji,
        String imageUrl,
        boolean active,
        int popularity,
        List<String> searchTokens) {

    /** Lower-case words. Searches match their beginnings, which an ordinary index can serve. */
    public static List<String> tokens(String... texts) {
        return Stream.of(texts)
                .flatMap(t -> Arrays.stream(t.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")))
                .filter(t -> !t.isBlank())
                .distinct()
                .toList();
    }
}
