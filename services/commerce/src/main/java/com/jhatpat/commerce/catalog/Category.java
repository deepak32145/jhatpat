package com.jhatpat.commerce.catalog;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

@Document("categories")
public record Category(@Id String id, String name, String emoji, int position) {}
