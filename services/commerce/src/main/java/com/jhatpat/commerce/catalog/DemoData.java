package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.order.Coupon;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.geo.GeoJsonPoint;
import org.springframework.stereotype.Component;

/** Fills an empty database for local work. Existing documents are left alone. */
@Component
@ConditionalOnProperty("app.seed-demo-data")
public class DemoData implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(DemoData.class);
    private final MongoTemplate mongo;

    DemoData(MongoTemplate mongo) {
        this.mongo = mongo;
    }

    /** category | name | brand | unit | emoji | price | mrp (rupees) | extra search words */
    private static final String PRODUCTS = """
            dairy | Toned Milk | Doodhwala | 500 ml | 🥛 | 28 | 28 | doodh
            dairy | Farm Eggs | Henhouse | 6 pcs | 🥚 | 54 | 66 | anda
            dairy | Salted Butter | Doodhwala | 100 g | 🧈 | 58 | 62 | makhan
            dairy | Cheese Slices | Doodhwala | 200 g | 🧀 | 129 | 150 |
            dairy | Sandwich Bread | Bakehouse | 400 g | 🍞 | 45 | 50 |
            dairy | Butter Croissant | Bakehouse | 2 pcs | 🥐 | 99 | 120 |
            fruits | Bananas | Farm Fresh | 6 pcs | 🍌 | 42 | 55 | kela
            fruits | Shimla Apples | Farm Fresh | 4 pcs | 🍎 | 149 | 190 | seb
            fruits | Nagpur Oranges | Farm Fresh | 1 kg | 🍊 | 89 | 110 | santra
            fruits | Green Grapes | Farm Fresh | 500 g | 🍇 | 75 | 95 | angoor
            fruits | Pineapple | Farm Fresh | 1 pc | 🍍 | 85 | 105 | ananas
            fruits | Lemons | Farm Fresh | 250 g | 🍋 | 24 | 32 | nimbu
            vegetables | Tomatoes | Farm Fresh | 500 g | 🍅 | 22 | 30 | tamatar
            vegetables | Onions | Farm Fresh | 1 kg | 🧅 | 38 | 48 | pyaz
            vegetables | Potatoes | Farm Fresh | 1 kg | 🥔 | 32 | 40 | aloo
            vegetables | Carrots | Farm Fresh | 500 g | 🥕 | 34 | 44 | gajar
            vegetables | Capsicum | Farm Fresh | 250 g | 🫑 | 29 | 38 | shimla mirch
            vegetables | Broccoli | Farm Fresh | 1 pc | 🥦 | 59 | 80 |
            vegetables | Button Mushrooms | Farm Fresh | 200 g | 🍄 | 49 | 60 |
            snacks | Salted Potato Chips | Crunchco | 90 g | 🥔 | 35 | 40 | crisps wafers
            snacks | Butter Popcorn | Crunchco | 120 g | 🍿 | 60 | 75 |
            snacks | Choco Chip Cookies | Bakehouse | 200 g | 🍪 | 80 | 95 | biscuit
            snacks | Milk Chocolate | Cocoa Lane | 110 g | 🍫 | 95 | 110 |
            snacks | Roasted Peanuts | Crunchco | 200 g | 🥜 | 55 | 65 | moongfali
            snacks | Instant Noodles | Slurp | 4 x 70 g | 🍜 | 56 | 60 | maggi
            drinks | Orange Juice | Squeezed | 1 L | 🧃 | 110 | 130 |
            drinks | Cola | Fizzy | 750 ml | 🥤 | 40 | 45 | cold drink soda
            drinks | Assam Tea | Chai Co | 250 g | 🍵 | 135 | 160 | chai
            drinks | Filter Coffee | Beanery | 200 g | ☕ | 185 | 220 |
            drinks | Tender Coconut | Farm Fresh | 1 pc | 🥥 | 65 | 80 | nariyal
            staples | Basmati Rice | Grainery | 1 kg | 🍚 | 142 | 180 | chawal
            staples | Whole Wheat Atta | Grainery | 5 kg | 🌾 | 249 | 290 | flour
            staples | Sunflower Oil | Grainery | 1 L | 🌻 | 148 | 175 | tel
            staples | Iodised Salt | Grainery | 1 kg | 🧂 | 26 | 28 | namak
            staples | Forest Honey | Beeline | 250 g | 🍯 | 165 | 199 | shahad
            household | Dishwash Liquid | Sparkle | 500 ml | 🧽 | 99 | 115 | vim cleaning
            household | Toilet Rolls | Softly | 4 pcs | 🧻 | 145 | 180 | tissue
            household | Laundry Detergent | Sparkle | 1 kg | 🧺 | 135 | 155 | washing powder
            household | Candles | Glow | 6 pcs | 🕯️ | 60 | 75 |
            personal | Bathing Soap | Softly | 4 x 100 g | 🧼 | 128 | 152 | sabun
            personal | Shampoo | Softly | 340 ml | 🧴 | 245 | 299 |
            personal | Toothbrush | Smile | 2 pcs | 🪥 | 70 | 90 |
            """;

    @Override
    public void run(ApplicationArguments args) {
        List.of(new Category("vegetables", "Vegetables", "🥦", 1),
                        new Category("fruits", "Fruits", "🍎", 2),
                        new Category("dairy", "Dairy, Bread & Eggs", "🥛", 3),
                        new Category("snacks", "Snacks & Munchies", "🍿", 4),
                        new Category("drinks", "Tea, Coffee & Drinks", "🧃", 5),
                        new Category("staples", "Atta, Rice & Oil", "🌾", 6),
                        new Category("household", "Cleaning & Home", "🧽", 7),
                        new Category("personal", "Personal Care", "🧴", 8))
                .forEach(this::add);

        var stores = List.of(
                new Store("ggn-sector-45", "Sector 45", "Sector 45", "Gurugram", new GeoJsonPoint(77.0667, 28.4430), 5000, true),
                new Store("ggn-cyber-city", "Cyber City", "DLF Cyber City", "Gurugram", new GeoJsonPoint(77.0890, 28.4949), 4000, true),
                new Store("del-saket", "Saket", "Saket", "New Delhi", new GeoJsonPoint(77.2167, 28.5245), 5000, true));
        stores.forEach(this::add);

        add(new Coupon("WELCOME50", "₹50 off your first order above ₹199", 19900, 5000, 0, 5000, true, true));
        add(new Coupon("SAVE10", "10% off above ₹499, up to ₹100", 49900, 0, 10, 10000, false, true));

        int popularity = 100;
        for (String line : PRODUCTS.lines().toList()) {
            String[] f = line.split("\\|", -1);
            for (int i = 0; i < f.length; i++) f[i] = f[i].trim();
            String id = String.join("-", Product.tokens(f[2], f[1]));
            add(new Product(id, f[1], f[2], f[0], f[3], f[1] + " from " + f[2] + ", " + f[3] + ".", f[4], null, true,
                    popularity--, Product.tokens(f[1], f[2], f[0], f[7])));
            for (Store s : stores) {
                // A few gaps make the out-of-stock state visible.
                int stock = Math.floorMod((s.id() + id).hashCode(), 17) == 0 ? 0 : 60;
                add(new Inventory(Inventory.key(s.id(), id), s.id(), id,
                        Long.parseLong(f[5]) * 100, Long.parseLong(f[6]) * 100, stock));
            }
        }
        log.info("Demo data is in place");
    }

    private void add(Object document) {
        try {
            mongo.insert(document);
        } catch (DuplicateKeyException e) {
            // Already there, from an earlier start or another replica.
        }
    }
}
