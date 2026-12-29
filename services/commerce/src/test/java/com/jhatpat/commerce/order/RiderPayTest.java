package com.jhatpat.commerce.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.jhatpat.commerce.common.AppProperties;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class RiderPayTest {
    private static final AppProperties.Pricing RATES = new AppProperties.Pricing(0, 0, 0, 2000, 600);

    private static long pay(double meters) {
        return Order.RiderPay.of(meters, RATES, Instant.EPOCH).amount();
    }

    @Test
    void paysPerDeliveryAndPerKilometreInWholeRupees() {
        assertThat(pay(0)).isEqualTo(2000);
        assertThat(pay(1000)).isEqualTo(2600);
        // 20 + 6 x 2.4 = 34.40
        assertThat(pay(2400)).isEqualTo(3400);
        // 20 + 6 x 47.674 = 306.04
        assertThat(pay(47_674)).isEqualTo(30_600);
        assertThat(Order.RiderPay.of(47_674.4, RATES, Instant.EPOCH).meters()).isEqualTo(47_674);
    }
}
