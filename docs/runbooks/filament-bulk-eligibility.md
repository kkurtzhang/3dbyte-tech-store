# Mix & Match: manage eligible filaments

In Medusa Admin, open **Eligible filaments**. Search for published, discountable
products in the public **Filament** category and its active public subcategories.
Select individual colours/variants, or uncheck them to remove them. Enabled preorder
variants are not eligible. An out-of-stock variant can be selected ahead of a restock;
the storefront still checks live stock and prevents overselling.

**Save eligibility** updates the list used by the storefront and cart pricing. Saving
an empty list turns the offer off without deleting its promotions. If another tab
saved first, reload the saved selection and reapply the intended edit.

Use **Discount rates** on the same screen to edit the 5-roll and 10-roll percentages
together. The 10-roll rate must be higher, both must be between 0% and 100%, and at
most two decimal places are allowed. This does not activate a draft, change the
5-/10-roll thresholds, or create missing promotions. Use Medusa's **Promotions**
screen to manage activation, not to edit individual rates in parallel with this editor.

## Release notes for operators

- Run the ordinary Medusa migrations before routing traffic to the new backend.
  The migration creates a private singleton selection table with no initial row.
- Before an admin saves, the backend uses the same `FILAMENT_BULK_CATALOG` it used
  previously. The first save takes ownership of eligibility for that environment.
  Its database selection, including an empty list, supersedes later changes to the
  environment variable. Staging and production are managed separately.
- No new selection or rate is enabled by deploying this code. Do not change the
  deployment environment variable to try to override an existing saved selection.
- If reverting to a build without the admin feature, that build reads the old
  environment variable only. Review the previous and saved selections before
  rolling it back; deleting the new table would discard saved choices.
