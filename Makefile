include $(TOPDIR)/rules.mk

PKG_VERSION:= 0.6.0
PKG_RELEASE:= 1

LUCI_MINIFY_JS:=0
LUCI_MINIFY_CSS:=0
LUCI_TITLE:=LuCI support for Zapret2
LUCI_DEPENDS:=+luci-base +rpcd +jshn +curl +ca-bundle
LUCI_PKGARCH:=all
PKG_LICENSE:=MIT

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
