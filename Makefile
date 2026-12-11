include $(TOPDIR)/rules.mk

LUCI_TITLE:=LuCI support for Zapret2
LUCI_DEPENDS:=+luci-base +rpcd +jshn +curl +ca-bundle
LUCI_PKGARCH:=all
PKG_LICENSE:=MIT

include $(TOPDIR)/feeds/luci/luci.mk
