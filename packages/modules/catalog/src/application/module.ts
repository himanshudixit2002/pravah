import { ArchiveProductUseCase } from './archive-product';
import { BulkEditUseCase } from './bulk-edit';
import { CreateCategoryUseCase } from './create-category';
import { CreateCollectionUseCase } from './create-collection';
import { CreateProductUseCase } from './create-product';
import { DeleteCategoryUseCase } from './delete-category';
import { DeleteCollectionUseCase } from './delete-collection';
import { type CatalogDeps } from './deps';
import { ExportProductsUseCase } from './export-products';
import { FeatureProductUseCase } from './feature-product';
import { ImportProductsUseCase } from './import-products';
import { MoveCategoryUseCase } from './move-category';
import { PublishToMarketplaceUseCase } from './publish-product';
import { GetCollectionQuery, ListCollectionsQuery } from './queries/collections';
import { GetProductQuery } from './queries/get-product';
import { GetProductSnapshotsQuery } from './queries/get-snapshots';
import { ListCategoriesQuery } from './queries/list-categories';
import { ListProductsQuery } from './queries/list-products';
import { LookupByBarcodeQuery } from './queries/lookup-by-barcode';
import { SearchProductsQuery } from './queries/search-products';
import { RestoreProductUseCase } from './restore-product';
import { ScheduleCollectionUseCase } from './schedule-collection';
import { SetPricingUseCase } from './set-pricing';
import { SetVariantsUseCase } from './set-variants';
import { UnpublishProductUseCase } from './unpublish-product';
import { UpdateCategoryUseCase } from './update-category';
import { UpdateCollectionUseCase } from './update-collection';
import { UpdateProductUseCase } from './update-product';
import { UploadMediaUseCase } from './upload-media';

/** Every use case and query of the context, wired to one set of dependencies. */
export interface CatalogModule {
  readonly createProduct: CreateProductUseCase;
  readonly updateProduct: UpdateProductUseCase;
  readonly archiveProduct: ArchiveProductUseCase;
  readonly restoreProduct: RestoreProductUseCase;
  readonly setVariants: SetVariantsUseCase;
  readonly setPricing: SetPricingUseCase;
  readonly uploadMedia: UploadMediaUseCase;
  readonly publishToMarketplace: PublishToMarketplaceUseCase;
  readonly unpublishProduct: UnpublishProductUseCase;
  readonly featureProduct: FeatureProductUseCase;
  readonly createCategory: CreateCategoryUseCase;
  readonly updateCategory: UpdateCategoryUseCase;
  readonly moveCategory: MoveCategoryUseCase;
  readonly deleteCategory: DeleteCategoryUseCase;
  readonly createCollection: CreateCollectionUseCase;
  readonly updateCollection: UpdateCollectionUseCase;
  readonly scheduleCollection: ScheduleCollectionUseCase;
  readonly deleteCollection: DeleteCollectionUseCase;
  readonly importProducts: ImportProductsUseCase;
  readonly exportProducts: ExportProductsUseCase;
  readonly bulkEdit: BulkEditUseCase;
  readonly getProduct: GetProductQuery;
  readonly listProducts: ListProductsQuery;
  readonly searchProducts: SearchProductsQuery;
  readonly lookupByBarcode: LookupByBarcodeQuery;
  readonly getSnapshots: GetProductSnapshotsQuery;
  readonly listCategories: ListCategoriesQuery;
  readonly getCollection: GetCollectionQuery;
  readonly listCollections: ListCollectionsQuery;
  readonly deps: CatalogDeps;
}

/** Composition helper: adapters in, use cases out. Apps call this from their container. */
export function createCatalogModule(deps: CatalogDeps): CatalogModule {
  return {
    createProduct: new CreateProductUseCase(deps),
    updateProduct: new UpdateProductUseCase(deps),
    archiveProduct: new ArchiveProductUseCase(deps),
    restoreProduct: new RestoreProductUseCase(deps),
    setVariants: new SetVariantsUseCase(deps),
    setPricing: new SetPricingUseCase(deps),
    uploadMedia: new UploadMediaUseCase(deps),
    publishToMarketplace: new PublishToMarketplaceUseCase(deps),
    unpublishProduct: new UnpublishProductUseCase(deps),
    featureProduct: new FeatureProductUseCase(deps),
    createCategory: new CreateCategoryUseCase(deps),
    updateCategory: new UpdateCategoryUseCase(deps),
    moveCategory: new MoveCategoryUseCase(deps),
    deleteCategory: new DeleteCategoryUseCase(deps),
    createCollection: new CreateCollectionUseCase(deps),
    updateCollection: new UpdateCollectionUseCase(deps),
    scheduleCollection: new ScheduleCollectionUseCase(deps),
    deleteCollection: new DeleteCollectionUseCase(deps),
    importProducts: new ImportProductsUseCase(deps),
    exportProducts: new ExportProductsUseCase(deps),
    bulkEdit: new BulkEditUseCase(deps),
    getProduct: new GetProductQuery(deps),
    listProducts: new ListProductsQuery(deps),
    searchProducts: new SearchProductsQuery(deps),
    lookupByBarcode: new LookupByBarcodeQuery(deps),
    getSnapshots: new GetProductSnapshotsQuery(deps),
    listCategories: new ListCategoriesQuery(deps),
    getCollection: new GetCollectionQuery(deps),
    listCollections: new ListCollectionsQuery(deps),
    deps,
  };
}
