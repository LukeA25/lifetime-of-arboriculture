import unittest

import server


class CheckoutTest(unittest.TestCase):
    def test_mixed_order(self):
        books, amount, note = server.parse_order(
            {"books": 2, "contributionCents": 2500, "note": " Thanks ", "price": 1}
        )
        book, gift = server.line_items(books, amount)
        self.assertEqual(note, "Thanks")
        self.assertEqual(book["quantity"], 2)
        self.assertEqual(book["price_data"]["unit_amount"], 5000)
        self.assertEqual(gift["price_data"]["unit_amount"], 2500)
        self.assertNotEqual(book["price_data"]["product_data"]["tax_code"],
                            gift["price_data"]["product_data"]["tax_code"])

    def test_invalid_orders(self):
        for order in ({}, {"books": True}, {"books": -1}, {"books": 21},
                      {"contributionCents": 99}, {"books": 1, "note": "x" * 501}):
            with self.subTest(order=order), self.assertRaises(ValueError):
                server.parse_order(order)
